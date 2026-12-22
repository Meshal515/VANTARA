/**
 * الخيطان الرفيعان لآخر التحديثات المحلي (خطة 27 نوفمبر، المرحلة 7). الخادم لا يكشف ولا يقرر:
 * - نسخة الحساب: ملخص صغير لصاحبه وحده (≤256KB)، يُستعاد في تثبيت جديد فلا يضيع ما كشفه جهازه.
 * - إشارات الأصحاب: حدث اكتشفه جهاز يصل لبقية حسابات النسخة، بلا روابط وبلا هوية المرسل في الرد. جهاز المستقبل
 *   يقبلها لمصدر مثبت عنده فقط ويمررها على قراره هو (لغته وسياسته)، فلا يطرق المصدر نفسه مرة ثانية.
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
const SIGNAL_TTL = 30 * 86_400_000;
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
  const delta = url?.searchParams.get('delta') === '1';
  const cursor = url?.searchParams.get('after') ?? '';
  let afterAt = -1;
  let afterId = '';
  if (cursor) {
    const sep = cursor.indexOf('|');
    if (sep <= 0) return reply({ error: 'bad_cursor' }, 400);
    const parsedAt = Number(cursor.slice(0, sep));
    if (!Number.isFinite(parsedAt) || parsedAt < 0) return reply({ error: 'bad_cursor' }, 400);
    afterAt = parsedAt;
    afterId = cursor.slice(sep + 1);
  }
  const legacy = cursor ? null : await env.DB.prepare('SELECT payload, updated_at FROM latest_backups WHERE user_id = ?').bind(userId).first<{ payload: string; updated_at: number }>();
  // Legacy restore keeps its publication-date ordering. Delta sync orders by a monotonic server write cursor.
  const order = delta ? 'updated_at' : 'at';
  const { results } = await env.DB.prepare(`SELECT event_id, payload, ${order} AS at FROM latest_backup_events WHERE user_id = ? AND (${order}, event_id) > (?, ?)
    ORDER BY ${order} ASC, event_id ASC LIMIT ?`).bind(userId, afterAt, afterId, PAGE).all<{ event_id: string; payload: string; at: number }>();
  const rows = results ?? [];
  const legacyParsed = legacy ? safeJsonParse<{ events?: unknown[] } | null>(legacy.payload, null) : null;
  const legacyEvents = Array.isArray(legacyParsed?.events) ? legacyParsed.events : [];
  const rowEvents = rows.map((r) => safeJsonParse<unknown>(r.payload, null)).filter((e) => e !== null);
  const events = [...legacyEvents, ...rowEvents];
  const last = rows[rows.length - 1];
  return reply({
    payload: legacy || rows.length ? { v: 2, events } : null,
    updatedAt: legacy?.updated_at ?? null,
    next: rows.length === PAGE && last ? `${last.at}|${last.event_id}` : null,
    ...(delta ? { checkpoint: last ? `${last.at}|${last.event_id}` : (cursor || '0|') } : {}),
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

async function upsertEvents(env: ThreadsEnv, userId: string, events: { id: string; at: number; serial: string }[], now: number): Promise<number> {
  if (!events.length) return 0;
  // إزالة التكرار داخل الدفعة واحتساب الصفوف الجديدة فعليًا فقط ضمن الحصة (تحديث حدث موجود لا يستهلك حصة إضافية)
  const deduped = [...new Map(events.map((e) => [e.id, e])).values()];
  // العدد من latest_backup_counts (يحدّثه trigger في 0056): قراءة صف واحد بدل عدّ كل أحداث الحساب في كل رفع
  const count = await env.DB.prepare('SELECT event_count AS n FROM latest_backup_counts WHERE user_id = ?').bind(userId).first<{ n: number }>();
  const currentTotal = Number(count?.n ?? 0);
  if (currentTotal + deduped.length > MAX_BACKUP_EVENTS) {
    let existingCount = 0;
    for (let i = 0; i < deduped.length; i += 80) {
      const slice = deduped.slice(i, i + 80);
      const placeholders = slice.map(() => '?').join(',');
      const row = await env.DB.prepare(
        `SELECT COUNT(*) AS n FROM latest_backup_events WHERE user_id = ? AND event_id IN (${placeholders})`,
      ).bind(userId, ...slice.map((e) => e.id)).first<{ n: number }>();
      existingCount += Number(row?.n ?? 0);
    }
    const netNew = deduped.length - existingCount;
    if (currentTotal + netNew > MAX_BACKUP_EVENTS) return -1;
  }
  await env.DB.batch(deduped.map((e) => env.DB.prepare(`INSERT INTO latest_backup_events (user_id, event_id, payload, at, updated_at) VALUES (?, ?, ?, ?, MAX(?, COALESCE((SELECT MAX(updated_at) FROM latest_backup_events WHERE user_id = ?), 0) + 1))
    ON CONFLICT(user_id, event_id) DO UPDATE SET payload = excluded.payload, at = excluded.at, updated_at = excluded.updated_at`).bind(userId, e.id, e.serial, e.at, now, userId)));
  return deduped.length;
}

/** الجهاز الذي أرسل الطلب، تضعه البوابة من الجلسة الموثقة (secure-index) لا العميل. */
export const INTERNAL_DEVICE_HEADER = 'x-vantara-internal-device';
const deviceOf = (request: Request) => str(request.headers.get(INTERNAL_DEVICE_HEADER), 200) || null;

export async function handleSignalsPost(request: Request, env: ThreadsEnv, userId: string, now: number): Promise<Response> {
  const body = (await request.json().catch(() => null)) as { signals?: unknown } | null;
  const list = (Array.isArray(body?.signals) ? body!.signals : []).slice(0, MAX_SIGNALS);
  const statements = [];
  for (const raw of list) {
    if (!raw || typeof raw !== 'object') continue;
    const s = raw as Record<string, unknown>;
    const eventId = str(s.eventId, 300), work = str(s.work, 220), title = str(s.title, 300), sourceId = str(s.sourceId, 160), at = num(s.at);
    if (!eventId || !work || !title || !sourceId || at == null || !SECTIONS.has(String(s.section)) || !KINDS.has(String(s.kind))) continue;
    if (/https?:\/\//i.test(`${title}${sourceId}${work}`)) continue;
    statements.push(env.DB.prepare(`INSERT OR IGNORE INTO latest_signals (sender_id, event_id, work, section, kind, season, number, title, source_id, at, created_at, sender_device)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).bind(userId, eventId, work, s.section, s.kind, num(s.season), num(s.number), title, sourceId, Math.min(at, now), now, deviceOf(request)));
  }
  // ترحيل مؤقت: الأقدم من 30 يومًا لا يحتاجه أحد (النتائج على الأجهزة). كل الإدراجات والتنظيف دفعة D1 واحدة (كان طلبًا لكل إشارة)
  statements.push(env.DB.prepare('DELETE FROM latest_signals WHERE created_at < ?').bind(now - SIGNAL_TTL));
  const results = await env.DB.batch(statements);
  const accepted = results.slice(0, -1).reduce((n, r) => n + Number((r as { meta?: { changes?: number } }).meta?.changes ?? 0), 0);
  return reply({ accepted });
}

export async function handleSignalsGet(url: URL, env: ThreadsEnv, userId: string, request?: Request): Promise<Response> {
  const after = Math.max(0, Number(url.searchParams.get('after')) || 0);
  // لا يرجع إلى كاشفه، ويصل بقية أجهزة الحساب نفسه. جهاز أو إشارة بلا جهاز معروف: يُستبعد الحساب كله كما كان
  const device = request ? deviceOf(request) : null;
  const { results } = await env.DB.prepare(`SELECT id, event_id, work, section, kind, season, number, title, source_id, at FROM latest_signals
    WHERE id > ? AND NOT (sender_id = ? AND (? IS NULL OR sender_device IS NULL OR sender_device = ?))
    ORDER BY id ASC LIMIT 200`).bind(after, userId, device, device).all<Record<string, unknown>>();
  const rows = results ?? [];
  return reply({
    // بلا هوية المرسل: صديقك يعرف أن فصلًا نزل، لا من اكتشفه
    signals: rows.map((r: Record<string, unknown>) => ({ eventId: r.event_id, work: r.work, section: r.section, kind: r.kind, season: r.season, number: r.number, title: r.title, sourceId: r.source_id, at: r.at })),
    next: rows.length ? Number(rows[rows.length - 1]!.id) : after,
  });
}
