/**
 * الخيطان الرفيعان لآخر التحديثات المحلي (خطة 27 نوفمبر، المرحلة 7). الخادم لا يكشف ولا يقرر، يحفظ ويوزّع فقط:
 * - السجل المشترك (`latest_signals`): ما يكشفه جهاز يصل كل أعضاء الخادم، بلا روابط وبلا هوية المرسل في الرد. دائم (لا
 *   يُحذف شيء من الخادم)، فمن غاب أي مدة ومن انضم اليوم يجد السجل كله. ما يظهر من مصادره يقرره جهاز المستقبِل.
 * - نسخة الحساب (`latest_backup_events`): ما كشفته أجهزة الحساب، لصاحبه وحده، تُستعاد في تثبيت جديد.
 * كلاهما يُقرأ من الأحدث للأقدم: أول رد يحمل ما نزل الآن مهما طال الغياب.
 */
import type { D1Database } from './types.ts';

export interface ThreadsEnv { DB: D1Database }

const MAX_BACKUP = 256 * 1024;
/** حد صريح لا تقليم صامت: ما زاد يُرفض برمز quota ويبقى في جهازه. */
const MAX_BACKUP_EVENTS = 50_000;
const MAX_EVENT_BYTES = 4 * 1024;
const MAX_UPLOAD = 100;
const PAGE = 500;
const MAX_SIGNALS = 100;
/** صفوف السجل المشترك في الرد الواحد لعميل حديث، ولعميل سابق (عقد 259: أقل من 200 يعني النهاية). */
const SHARED_PAGE = 500;
const LEGACY_SIGNALS_PAGE = 200;
const SECTIONS = new Set(['manga', 'anime', 'cinema']);
const KINDS = new Set(['chapter', 'episode', 'movie']);
const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json; charset=utf-8' } });
const str = (v: unknown, n: number) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, n) : null);
const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null);

const safeJsonParse = <T>(raw: string | null | undefined, fallback: T): T => {
  if (typeof raw !== 'string' || !raw) return fallback;
  try { return JSON.parse(raw) as T; } catch { return fallback; }
};

/**
 * النسخة كلها صفحة صفحة: الصف القديم (رفع الإصدارات السابقة) في الصفحة الأولى، ثم الأحداث بترتيب (at, id). الجهاز يدمج
 * بالمعرّف، فالتكرار بين الاثنين لا يضر.
 */
export async function handleBackupGet(env: ThreadsEnv, userId: string, url?: URL): Promise<Response> {
  if (url?.searchParams.get('order') === 'new') return backupNewestFirst(env, userId, url.searchParams.get('before') ?? '');
  const delta = url?.searchParams.get('delta') === '1';
  const cursor = url?.searchParams.get('after') ?? '';
  const from = cursor ? parseCursor(cursor) : { at: -1, id: '' };
  if (!from) return reply({ error: 'bad_cursor' }, 400);
  const legacy = cursor ? null : await legacyBackup(env, userId);
  // Legacy restore keeps its publication-date ordering. Delta sync orders by a monotonic server write cursor.
  const order = delta ? 'updated_at' : 'at';
  const { results } = await env.DB.prepare(`SELECT event_id, payload, ${order} AS at FROM latest_backup_events WHERE user_id = ? AND (${order}, event_id) > (?, ?)
    ORDER BY ${order} ASC, event_id ASC LIMIT ?`).bind(userId, from.at, from.id, PAGE).all<{ event_id: string; payload: string; at: number }>();
  const rows = results ?? [];
  const events = [...(legacy?.events ?? []), ...rows.map((r) => safeJsonParse<unknown>(r.payload, null)).filter((e) => e !== null)];
  const last = rows[rows.length - 1];
  return reply({
    payload: legacy || rows.length ? { v: 2, events } : null,
    updatedAt: legacy?.updated_at ?? null,
    next: rows.length === PAGE && last ? `${last.at}|${last.event_id}` : null,
    ...(delta ? { checkpoint: last ? `${last.at}|${last.event_id}` : (cursor || '0|') } : {}),
  });
}

function parseCursor(cursor: string): { at: number; id: string } | null {
  const sep = cursor.indexOf('|');
  const at = sep > 0 ? Number(cursor.slice(0, sep)) : NaN;
  return Number.isFinite(at) && at >= 0 ? { at, id: cursor.slice(sep + 1) } : null;
}

/** صف الإصدارات السابقة (نسخة كاملة في صف واحد). */
async function legacyBackup(env: ThreadsEnv, userId: string): Promise<{ events: unknown[]; updated_at: number } | null> {
  const row = await env.DB.prepare('SELECT payload, updated_at FROM latest_backups WHERE user_id = ?').bind(userId).first<{ payload: string; updated_at: number }>();
  if (!row) return null;
  const parsed = safeJsonParse<{ events?: unknown[] } | null>(row.payload, null);
  return { events: Array.isArray(parsed?.events) ? parsed.events : [], updated_at: row.updated_at };
}

/**
 * الاستعادة في تثبيت جديد: من الأحدث للأقدم. الصفحة الأولى تحمل `checkpoint` (آخر كتابة على الخادم الآن)، فتكمل المزامنة
 * التفاضلية من حيث بدأت الاستعادة بلا تنزيل النسخة مرتين.
 */
async function backupNewestFirst(env: ThreadsEnv, userId: string, before: string): Promise<Response> {
  const from = before ? parseCursor(before) : { at: Number.MAX_SAFE_INTEGER, id: '' };
  if (!from) return reply({ error: 'bad_cursor' }, 400);
  const last = before ? null : await env.DB.prepare('SELECT updated_at, event_id FROM latest_backup_events WHERE user_id = ? ORDER BY updated_at DESC, event_id DESC LIMIT 1')
    .bind(userId).first<{ updated_at: number; event_id: string }>();
  const legacy = before ? null : await legacyBackup(env, userId);
  const { results } = await env.DB.prepare(`SELECT event_id, payload, at FROM latest_backup_events WHERE user_id = ? AND (at, event_id) < (?, ?)
    ORDER BY at DESC, event_id DESC LIMIT ?`).bind(userId, from.at, from.id, PAGE).all<{ event_id: string; payload: string; at: number }>();
  const rows = results ?? [];
  const tail = rows[rows.length - 1];
  return reply({
    order: 'new',
    payload: { v: 2, events: [...(legacy?.events ?? []), ...rows.map((r) => safeJsonParse<unknown>(r.payload, null)).filter((e) => e !== null)] },
    next: rows.length === PAGE && tail ? `${tail.at}|${tail.event_id}` : null,
    ...(before ? {} : { checkpoint: last ? `${last.updated_at}|${last.event_id}` : '0|' }),
  });
}

/** حدث النسخة كما يرفعه الجهاز (بلا روابط): يُقبل بمعرّفه ووقته وحجم محدود، وإلا يُرفض صراحة لا يُقلَّم. */
function backupEvent(raw: unknown): { id: string; at: number; serial: string } | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const e = raw as Record<string, unknown>;
  const id = str(e.id, 301), at = num(e.at);
  // معرّف يُقصّ يطابق غيره فيمحوه، ووقت سالب لا تصله الاستعادة: كلاهما يُرفض صراحة
  if (!id || id.length > 300 || at == null || at < 0) return null;
  const serial = JSON.stringify(e);
  if (serial.length > MAX_EVENT_BYTES || /https?:\/\//i.test(serial)) return null;
  return { id, at, serial };
}

/**
 * النسخة القديمة (جهاز بإصدار سابق يرفع كل شيء دفعة): تُدمج بالمعرّف مع ما عندنا ولا تستبدله. كان كل رفع يمحو ما رفعه
 * جهاز آخر لصاحب الحساب نفسه.
 */
export async function handleBackupPut(request: Request, env: ThreadsEnv, userId: string, now: number): Promise<Response> {
  const text = await request.text();
  if (text.length > MAX_BACKUP + 1024) return reply({ error: 'too_large' }, 413);
  let body: { payload?: unknown } | null = null;
  try { body = JSON.parse(text); } catch { return reply({ error: 'json' }, 400); }
  const payload = body?.payload as { events?: unknown } | undefined;
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return reply({ error: 'payload' }, 400);
  if (/https?:\/\//i.test(JSON.stringify(payload))) return reply({ error: 'urls_not_allowed' }, 400);
  const events = (Array.isArray(payload.events) ? payload.events : []).map(backupEvent).filter((e): e is { id: string; at: number; serial: string } => e !== null);
  const written = await upsertEvents(env, userId, events, now);
  return written < 0 ? reply({ error: 'quota', limit: MAX_BACKUP_EVENTS }, 409) : reply({ ok: true, events: written });
}

/** الرفع التفاضلي: ما لم يُرفع بعد، حتى 100 حدث في الطلب، بدفعة D1 واحدة. */
export async function handleBackupEventsPost(request: Request, env: ThreadsEnv, userId: string, now: number): Promise<Response> {
  const body = (await request.json().catch(() => null)) as { events?: unknown } | null;
  const raw = Array.isArray(body?.events) ? body!.events : null;
  if (!raw || raw.length > MAX_UPLOAD) return reply({ error: 'events' }, 400);
  const events = raw.map(backupEvent);
  // حدث مرفوض يُقال مع رقمه؛ لا يضيع وسط الدفعة بصمت
  const rejected = events.flatMap((e, i) => (e ? [] : [i]));
  const written = await upsertEvents(env, userId, events.filter((e): e is { id: string; at: number; serial: string } => e !== null), now);
  return written < 0 ? reply({ error: 'quota', limit: MAX_BACKUP_EVENTS }, 409) : reply({ ok: true, events: written, rejected });
}

type BackupRow = { id: string; at: number; serial: string };

/** نفس قاعدة المخزن على الجهاز (mergeEvent): الأقدم وقتًا يفوز، والمصادر اتحاد. */
function mergeBackup(old: string | undefined, next: BackupRow): BackupRow {
  const before = safeJsonParse<Record<string, unknown> | null>(old, null);
  if (!before) return next;
  const after = JSON.parse(next.serial) as Record<string, unknown>;
  const list = (v: unknown) => (Array.isArray(v) ? (v as { s?: unknown }[]) : null);
  const sources = new Map([...(list(before.sources) ?? []), ...(list(after.sources) ?? [])].map((x) => [String(x?.s), x]));
  const oldest = (key: string) => Math.min(...[before[key], after[key]].map(num).filter((v): v is number => v !== null));
  const at = oldest('at');
  const times = Object.fromEntries(['firstSeenAt', 'publishedAt'].filter((k) => num(before[k]) !== null || num(after[k]) !== null).map((k) => [k, oldest(k)]));
  const merged = { ...before, ...after, at, ...times, ...(sources.size ? { sources: [...sources.values()] } : {}) };
  const serial = JSON.stringify(merged);
  return serial.length > MAX_EVENT_BYTES ? { id: next.id, at, serial: old! } : { id: next.id, at, serial };
}

async function upsertEvents(env: ThreadsEnv, userId: string, events: BackupRow[], now: number): Promise<number> {
  if (!events.length) return 0;
  const deduped = [...new Map(events.map((e) => [e.id, e])).values()];
  // الموجود من هذه الدفعة: لا يستهلك حصة، ويُدمج، وما لم يتغير لا يُكتب ولا يُرسل من جديد لبقية أجهزة الحساب
  const { results } = await env.DB.prepare('SELECT event_id, payload FROM latest_backup_events WHERE user_id = ? AND event_id IN (SELECT value FROM json_each(?))')
    .bind(userId, JSON.stringify(deduped.map((e) => e.id))).all<{ event_id: string; payload: string }>();
  const have = new Map((results ?? []).map((r) => [r.event_id, r.payload]));
  // العدد من latest_backup_counts (يحدّثه trigger في 0056): قراءة صف واحد بدل عدّ كل أحداث الحساب في كل رفع
  const count = await env.DB.prepare('SELECT event_count AS n FROM latest_backup_counts WHERE user_id = ?').bind(userId).first<{ n: number }>();
  if (Number(count?.n ?? 0) + deduped.length - have.size > MAX_BACKUP_EVENTS) return -1;
  const changed = deduped.map((e) => mergeBackup(have.get(e.id), e)).filter((e) => have.get(e.id) !== e.serial);
  if (changed.length) await env.DB.batch(changed.map((e) => env.DB.prepare(`INSERT INTO latest_backup_events (user_id, event_id, payload, at, updated_at) VALUES (?, ?, ?, ?, MAX(?, COALESCE((SELECT MAX(updated_at) FROM latest_backup_events WHERE user_id = ?), 0) + 1))
    ON CONFLICT(user_id, event_id) DO UPDATE SET payload = excluded.payload, at = excluded.at, updated_at = excluded.updated_at`).bind(userId, e.id, e.serial, e.at, now, userId)));
  return deduped.length;
}

/** الجهاز الذي أرسل الطلب، تضعه البوابة من الجلسة الموثقة (secure-index) لا العميل. */
export const INTERNAL_DEVICE_HEADER = 'x-vantara-internal-device';
const deviceOf = (request: Request) => str(request.headers.get(INTERNAL_DEVICE_HEADER), 200) || null;

export async function handleSignalsPost(request: Request, env: ThreadsEnv, userId: string, now: number): Promise<Response> {
  const body = (await request.json().catch(() => null)) as { v?: unknown; signals?: unknown } | null;
  const list = (Array.isArray(body?.signals) ? body!.signals : []).slice(0, MAX_SIGNALS);
  const statements = [];
  for (const raw of list) {
    if (!raw || typeof raw !== 'object') continue;
    const s = raw as Record<string, unknown>;
    const eventId = str(s.eventId, 300), work = str(s.work, 220), title = str(s.title, 300), sourceId = str(s.sourceId, 160), at = num(s.at);
    if (!eventId || !work || !title || !sourceId || at == null || !SECTIONS.has(String(s.section)) || !KINDS.has(String(s.kind))) continue;
    if (/https?:\/\//i.test(`${title}${sourceId}${work}`)) continue;
    // عميل حديث يقول إن كان الوقت تاريخ نشر أو وقت رصد؛ السابق لا يقول، فيبقى مجهولًا
    const dated = body?.v === 2 ? Number(s.dated === true) : null;
    // الحدث نفسه من المصدر نفسه صف واحد للخادم كله: عشرة أعضاء كشفوه لا يكتبونه عشر مرات ولا ينزّله الغائب عشر مرات
    statements.push(env.DB.prepare(`INSERT OR IGNORE INTO latest_signals (sender_id, event_id, work, section, kind, season, number, title, source_id, at, created_at, sender_device, dated)
      SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ? WHERE NOT EXISTS (SELECT 1 FROM latest_signals WHERE event_id = ? AND source_id = ?)`)
      .bind(userId, eventId, work, s.section, s.kind, num(s.season), num(s.number), title, sourceId, Math.min(at, now), now, deviceOf(request), dated, eventId, sourceId));
  }
  if (!statements.length) return reply({ accepted: 0 });
  const results = await env.DB.batch(statements);
  const accepted = results.reduce((n, r) => n + Number((r as { meta?: { changes?: number } }).meta?.changes ?? 0), 0);
  return reply({ accepted });
}

interface SignalRow { id: number; event_id: string; work: string; section: string; kind: string; season: number | null; number: number | null; title: string; source_id: string; at: number; dated: number | null; sender_id: string; sender_device: string | null }
const SIGNAL_COLUMNS = 'id, event_id, work, section, kind, season, number, title, source_id, at, dated, sender_id, sender_device';

export async function handleSignalsGet(url: URL, env: ThreadsEnv, userId: string, request?: Request): Promise<Response> {
  const after = Math.max(0, Number(url.searchParams.get('after')) || 0);
  const device = request ? deviceOf(request) : null;
  // لا يرجع إلى كاشفه، ويصل بقية أجهزة الحساب نفسه. جهاز أو إشارة بلا جهاز معروف: يُستبعد الحساب كله كما كان
  const mine = (r: SignalRow) => r.sender_id === userId && (!device || !r.sender_device || r.sender_device === device);
  if (url.searchParams.get('v') === '2') return sharedNewestFirst(url, env, after, mine);
  // عقد الإصدارات السابقة: من الأقدم، وأقل من 200 يعني النهاية. `next` يعبر المفحوص كله لا المُرسل وحده: كان جهاز يكشف
  // وحده يعيد قراءة كل إشاراته في كل فحص
  const out: SignalRow[] = [];
  let cursor = after;
  for (let page = 0; page < 10 && out.length < LEGACY_SIGNALS_PAGE; page += 1) {
    const { results } = await env.DB.prepare(`SELECT ${SIGNAL_COLUMNS} FROM latest_signals WHERE id > ? ORDER BY id ASC LIMIT ?`).bind(cursor, LEGACY_SIGNALS_PAGE).all<SignalRow>();
    const rows = results ?? [];
    for (const row of rows) {
      if (out.length >= LEGACY_SIGNALS_PAGE) break;
      cursor = row.id;
      if (!mine(row)) out.push(row);
    }
    if (rows.length < LEGACY_SIGNALS_PAGE) break;
  }
  return reply({
    // بلا هوية المرسل: صديقك يعرف أن فصلًا نزل، لا من اكتشفه
    signals: out.map((r) => ({ eventId: r.event_id, work: r.work, section: r.section, kind: r.kind, season: r.season, number: r.number, title: r.title, sourceId: r.source_id, at: r.at })),
    next: cursor,
  });
}

/**
 * السجل المشترك من الأحدث للأقدم بين `after` (آخر ما عند الجهاز) و`before` (فجوة لم تكتمل). حدث واحد لكل معرّف بمصادره
 * كلها. `all=1`: تثبيت جديد، فما كشفه هذا الجهاز نفسه قبل حذف التطبيق يرجع أيضًا.
 */
async function sharedNewestFirst(url: URL, env: ThreadsEnv, after: number, mine: (r: SignalRow) => boolean): Promise<Response> {
  const before = Number(url.searchParams.get('before')) || Number.MAX_SAFE_INTEGER;
  const all = url.searchParams.get('all') === '1';
  const { results } = await env.DB.prepare(`SELECT ${SIGNAL_COLUMNS} FROM latest_signals WHERE id > ? AND id < ? ORDER BY id DESC LIMIT ?`)
    .bind(after, before, SHARED_PAGE).all<SignalRow>();
  const rows = results ?? [];
  const events = new Map<string, Record<string, unknown> & { at: number; dated: boolean | null; sources: string[] }>();
  for (const r of rows) {
    if (!all && mine(r)) continue;
    const e = events.get(r.event_id);
    const dated = r.dated == null ? null : r.dated === 1;
    if (!e) events.set(r.event_id, { id: r.event_id, work: r.work, section: r.section, kind: r.kind, season: r.season, number: r.number, title: r.title, at: r.at, dated, sources: [r.source_id] });
    else {
      if (!e.sources.includes(r.source_id)) e.sources.push(r.source_id);
      if (r.at < e.at) { e.at = r.at; e.dated = dated; }
    }
  }
  // قاعدة استُعيدت من نسخة أقدم: مؤشر الجهاز فوق أعلى رقم، فيبدأ من جديد بدل ألا يستلم شيئًا أبدًا
  const top = rows.length || !after ? null : await env.DB.prepare('SELECT MAX(id) AS id FROM latest_signals').first<{ id: number | null }>();
  return reply({
    v: 2,
    events: [...events.values()],
    newest: rows[0]?.id ?? null,
    oldest: rows[rows.length - 1]?.id ?? null,
    more: rows.length === SHARED_PAGE,
    ...(top && Number(top.id ?? 0) < after ? { reset: true } : {}),
  });
}
