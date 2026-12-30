/**
 * «لست أنا» (قرار المالك، 4 ديسمبر 2026): تغيير أمني (كلمة المرور، الرمز، إخراج جهاز) من جهاز أُضيف حديثًا إلى
 * الحساب، وفيه أجهزة أقدم منه، يُنفَّذ لكن يُسجَّل بما يكفي لعكسه، وما فيه من إخراج للأجهزة الأقدم يتأجل حتى تنتهي
 * المهلة. أي جهاز أقدم يلغيه خلالها: يرجع ما كان، ويخرج الجهاز الجديد.
 *
 * الإلغاء والعرض بإثبات الجهاز القديم نفسه لا بجلسة: من استولى على حساب بلا رمز ووضع رمزًا لا يحبس صاحبه خارج
 * زر «لست أنا». لا شيء يُجبر أحدًا على شيء: من غيّر من جهاز قديم ينفّذ فورًا كما كان.
 */
import { hmacHex } from './residency.ts';
import type { D1PreparedStatement, Env } from './types.ts';

/** جهاز أُضيف إلى الحساب خلال هذه المدة «جديد» عليه. */
export const NEW_DEVICE_MS = 7 * 24 * 60 * 60 * 1000;
/** مهلة «لست أنا». */
export const UNDO_WINDOW_MS = 72 * 60 * 60 * 1000;

type Claims = { userId: string; deviceId: string };
type DeviceRow = { device_id: string; created_at: number };

const jsonOut = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json; charset=utf-8' } });

/**
 * هل هذا التغيير من جهاز جديد على الحساب؟ يرجع الأجهزة الأقدم منه (هم من يُسألون)، أو null إن كان الجهاز قديمًا
 * أو وحيدًا على الحساب (لا أحد يُسأل).
 */
export async function newDeviceGuard(env: Env, claims: Claims, now: number): Promise<{ addedAt: number; older: string[]; others: string[] } | null> {
  const { results } = await env.DB.prepare(
    'SELECT device_id, created_at FROM trusted_devices WHERE user_id = ? AND revoked_at IS NULL',
  ).bind(claims.userId).all<DeviceRow>();
  const rows = results ?? [];
  const actor = rows.find((row) => row.device_id === claims.deviceId);
  if (!actor || actor.created_at <= now - NEW_DEVICE_MS) return null;
  const older = rows.filter((row) => row.device_id !== claims.deviceId && row.created_at < actor.created_at).map((row) => row.device_id);
  const others = rows.filter((row) => row.device_id !== claims.deviceId).map((row) => row.device_id);
  return older.length ? { addedAt: actor.created_at, older, others } : null;
}

/** صف كلمة المرور أو الرمز كما هو قبل التغيير، لإرجاعه حرفيًا عند «لست أنا». */
export async function priorSecrets(env: Env, userId: string): Promise<string> {
  const [password, pin] = await Promise.all([
    env.DB.prepare('SELECT password_hash, salt, iterations, updated_at FROM account_passwords WHERE user_id = ?').bind(userId).first(),
    env.DB.prepare('SELECT pin_hash, salt, digits, updated_at FROM account_pins WHERE user_id = ?').bind(userId).first(),
  ]);
  return JSON.stringify({ password: password ?? null, pin: pin ?? null });
}

export async function recordSecurityEvent(
  env: Env,
  input: { userId: string; kind: string; actorDeviceId: string; actorAddedAt: number; prior: string | null; pendingRevocations: string[]; now: number },
): Promise<{ id: string; undoUntil: number }> {
  const id = crypto.randomUUID();
  const undoUntil = input.now + UNDO_WINDOW_MS;
  await env.DB.prepare(
    `INSERT INTO security_events (id, user_id, kind, actor_device_id, actor_added_at, prior, pending_revocations, created_at, undo_until, status)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'OPEN')`,
  ).bind(id, input.userId, input.kind, input.actorDeviceId, input.actorAddedAt, input.prior,
    JSON.stringify(input.pendingRevocations), input.now, undoUntil).run();
  return { id, undoUntil };
}

/** ما انتهت مهلته يكتمل: الأجهزة المؤجل إخراجها تخرج. يجري من المهمة الدورية وعند كل عرض. */
export async function completeSecurityEvents(env: Env, now: number, userId: string | null = null): Promise<void> {
  const { results } = await env.DB.prepare(
    `SELECT id, user_id, pending_revocations FROM security_events
      WHERE status = 'OPEN' AND undo_until <= ? ${userId ? 'AND user_id = ?' : ''} LIMIT 100`,
  ).bind(...(userId ? [now, userId] : [now])).all<{ id: string; user_id: string; pending_revocations: string | null }>();
  // «لست أنا» قد تسبق بين القراءة والكتابة: كل إخراج مشروط بأن الحدث ما زال مفتوحًا
  const open = "EXISTS (SELECT 1 FROM security_events WHERE id = ? AND status = 'OPEN')";
  for (const event of results ?? []) {
    const devices = parseList(event.pending_revocations);
    await env.DB.batch([
      ...devices.flatMap((deviceId) => [
        env.DB.prepare(
          `UPDATE trusted_devices SET revoked_at = ?, pin_grant_hash = NULL WHERE user_id = ? AND device_id = ? AND revoked_at IS NULL AND ${open}`,
        ).bind(now, event.user_id, deviceId, event.id),
        env.DB.prepare(`DELETE FROM notify_devices WHERE user_id = ? AND device_id = ? AND ${open}`).bind(event.user_id, deviceId, event.id),
      ]),
      env.DB.prepare(`UPDATE security_events SET status = 'DONE', prior = NULL WHERE id = ? AND status = 'OPEN'`).bind(event.id),
    ]);
  }
}

/**
 * يثبت أن الطالب جهاز موثوق على الحساب (معرّفه واعتماده)، بلا جلسة ولا رمز. يرجع وقت إضافته إلى الحساب أو null.
 */
async function provenDevice(env: Env, body: Record<string, unknown> | null): Promise<{ userId: string; deviceId: string; addedAt: number; limited: boolean } | null> {
  const userId = typeof body?.['userId'] === 'string' ? body['userId'] : '';
  const deviceId = typeof body?.['deviceId'] === 'string' ? body['deviceId'] : '';
  const credential = body?.['deviceCredential'];
  if (!userId || deviceId.length < 8 || typeof credential !== 'string' || credential.length < 16) return null;
  const hash = await hmacHex(env.VANTARA_DEVICE_PEPPER, credential);
  const row = await env.DB.prepare(
    `SELECT t.created_at, (a.badge = 'owner' AND t.admin_pending_at IS NOT NULL) AS limited
       FROM trusted_devices t JOIN accounts a USING (user_id)
      WHERE t.device_id = ? AND t.user_id = ? AND t.credential_hash = ? AND t.revoked_at IS NULL`,
  ).bind(deviceId, userId, hash).first<{ created_at: number; limited: number | null }>();
  // جهاز غير إداري على حساب المالك لا يحكم على أجهزته الأخرى (admin-devices.ts)
  return row ? { userId, deviceId, addedAt: row.created_at, limited: Boolean(row.limited) } : null;
}

/** جهاز الحدث على حساب المالك ولم يُعتمد للإدارة بعد (`e` صف security_events). */
const ADMIN_PENDING = `EXISTS (SELECT 1 FROM trusted_devices t JOIN accounts a ON a.user_id = t.user_id AND a.badge = 'owner'
  WHERE t.device_id = e.actor_device_id AND t.user_id = e.user_id AND t.revoked_at IS NULL AND t.admin_pending_at IS NOT NULL)`;

/** التغييرات المفتوحة التي يستطيع هذا الجهاز إلغاءها (أُجريت من جهاز أحدث منه). */
export async function listSecurityEvents(request: Request, env: Env, now: number): Promise<Response> {
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const device = await provenDevice(env, body);
  if (!device) return jsonOut({ error: 'device_untrusted' }, 401);
  await completeSecurityEvents(env, now, device.userId);
  if (device.limited) return jsonOut({ events: [] });
  // needsAdmin: الجهاز على حساب المالك ولم يُعتمد للإدارة بعد. «هذا أنا» يعتمده (approve-device)، ويبقى الطلب ظاهرًا
  // لكل جهاز إداري حتى يُقرَّر ولو انتهت مهلة التراجع: مرة لكل جهاز، بآخر دخول له
  const { results } = await env.DB.prepare(
    `SELECT e.id, e.kind, e.created_at, e.undo_until, ${ADMIN_PENDING} AS needs_admin
       FROM security_events e
      WHERE e.user_id = ? AND e.actor_device_id != ?
        AND ((e.status = 'OPEN' AND e.actor_added_at > ?)
          OR (e.status IN ('OPEN', 'DONE') AND e.kind = 'device_added' AND ${ADMIN_PENDING}
              AND e.rowid = (SELECT MAX(l.rowid) FROM security_events l
                              WHERE l.user_id = e.user_id AND l.actor_device_id = e.actor_device_id AND l.kind = 'device_added')))
      ORDER BY e.created_at DESC LIMIT 20`,
  ).bind(device.userId, device.deviceId, device.addedAt).all<{ id: string; kind: string; created_at: number; undo_until: number; needs_admin: number }>();
  return jsonOut({ events: (results ?? []).map((e) => ({ id: e.id, kind: e.kind, at: e.created_at, undoUntil: e.undo_until, needsAdmin: Boolean(e.needs_admin) })) });
}

/** «لست أنا»: يرجع كلمة المرور والرمز كما كانا، ويُخرج الجهاز الجديد، ويلغي ما تأجل إخراجه. */
export async function undoSecurityEvent(request: Request, env: Env, now: number): Promise<Response> {
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const device = await provenDevice(env, body);
  if (!device) return jsonOut({ error: 'device_untrusted' }, 401);
  const eventId = typeof body?.['eventId'] === 'string' ? body['eventId'] : '';
  const event = await env.DB.prepare(
    `SELECT e.id, e.actor_device_id, e.actor_added_at, e.undo_until, e.status, ${ADMIN_PENDING} AS needs_admin FROM security_events e
      WHERE e.id = ? AND e.user_id = ? AND e.status IN ('OPEN', 'DONE')`,
  ).bind(eventId, device.userId).first<{ id: string; actor_device_id: string; actor_added_at: number; undo_until: number; status: string; needs_admin: number }>();
  const undoable = event?.status === 'OPEN' && event.undo_until > now && event.actor_added_at > device.addedAt;
  // طلب إداري انتهت مهلة تراجعه (أو يقرره جهاز إداري أحدث منه): «لست أنا» رفض له، يُخرج الجهاز وحده. لا أسرار تُرجَع،
  // فالجهاز المعلّق لا يغيّر أسرار المالك أصلًا
  if (event && !undoable && event.needs_admin && !device.limited && event.actor_device_id !== device.deviceId) {
    const [out] = await env.DB.batch([
      env.DB.prepare('UPDATE trusted_devices SET revoked_at = ?, pin_grant_hash = NULL WHERE user_id = ? AND device_id = ? AND revoked_at IS NULL AND admin_pending_at IS NOT NULL')
        .bind(now, device.userId, event.actor_device_id),
      env.DB.prepare('DELETE FROM notify_devices WHERE user_id = ? AND device_id = ?').bind(device.userId, event.actor_device_id),
    ]);
    return out?.meta?.changes ? jsonOut({ ok: true, undone: true }) : jsonOut({ error: 'not_undoable' }, 409);
  }
  // الجهاز الأحدث لا يلغي تغيير جهاز أقدم منه، ولا يلغي أحد تغييره هو
  if (!event || !undoable || device.limited || event.actor_device_id === device.deviceId) {
    return jsonOut({ error: 'not_undoable' }, 409);
  }
  // ما يُرجَع هو ما قبل أول تغيير مفتوح من هذا الجهاز، أيًّا كان الحدث المضغوط: «ما قبل» تغييره الثاني هو رمزه الأول،
  // و«جهاز جديد» لا يحمل شيئًا، فكان الإلغاء يترك رمز الدخيل ويحبس صاحب الحساب خارجه.
  const first = await env.DB.prepare(
    `SELECT prior FROM security_events WHERE user_id = ? AND actor_device_id = ? AND status = 'OPEN' AND prior IS NOT NULL
      ORDER BY created_at ASC, rowid ASC LIMIT 1`,
  ).bind(device.userId, event.actor_device_id).first<{ prior: string }>();
  const prior = parsePrior(first?.prior ?? null);
  const open = "EXISTS (SELECT 1 FROM security_events WHERE id = ? AND status = 'OPEN')";
  // سر وضعه جهاز آخر بعد الدخيل يبقى: سر الدخيل وحده يحمل وقت أحد أحداثه (السر وحدثه يُكتبان بالوقت نفسه)
  const notOwners = (table: string) => `NOT EXISTS (SELECT 1 FROM ${table} WHERE user_id = ? AND updated_at NOT IN (
    SELECT created_at FROM security_events WHERE user_id = ? AND actor_device_id = ?))`;
  const guard = [event.id, device.userId, device.userId, event.actor_device_id];
  const statements: D1PreparedStatement[] = [];
  if (prior) {
    statements.push(prior.password
      ? env.DB.prepare(
        `INSERT INTO account_passwords (user_id, password_hash, salt, iterations, failed, locked_until, updated_at)
         SELECT ?, ?, ?, ?, 0, 0, ? WHERE ${open} AND ${notOwners('account_passwords')}
         ON CONFLICT(user_id) DO UPDATE SET password_hash = excluded.password_hash, salt = excluded.salt,
           iterations = excluded.iterations, failed = 0, locked_until = 0, updated_at = excluded.updated_at`,
      ).bind(device.userId, prior.password['password_hash'], prior.password['salt'], prior.password['iterations'], prior.password['updated_at'], ...guard)
      : env.DB.prepare(`DELETE FROM account_passwords WHERE user_id = ? AND ${open} AND ${notOwners('account_passwords')}`).bind(device.userId, ...guard));
    statements.push(prior.pin
      ? env.DB.prepare(
        `INSERT INTO account_pins (user_id, pin_hash, salt, digits, failed, locked_until, updated_at)
         SELECT ?, ?, ?, ?, 0, 0, ? WHERE ${open} AND ${notOwners('account_pins')}
         ON CONFLICT(user_id) DO UPDATE SET pin_hash = excluded.pin_hash, salt = excluded.salt, digits = excluded.digits,
           failed = 0, locked_until = 0, updated_at = excluded.updated_at`,
      ).bind(device.userId, prior.pin['pin_hash'], prior.pin['salt'], prior.pin['digits'], prior.pin['updated_at'], ...guard)
      : env.DB.prepare(`DELETE FROM account_pins WHERE user_id = ? AND ${open} AND ${notOwners('account_pins')}`).bind(device.userId, ...guard));
  }
  statements.push(
    env.DB.prepare(`UPDATE trusted_devices SET revoked_at = ?, pin_grant_hash = NULL WHERE user_id = ? AND device_id = ? AND revoked_at IS NULL AND ${open}`)
      .bind(now, device.userId, event.actor_device_id, event.id),
    env.DB.prepare(`DELETE FROM notify_devices WHERE user_id = ? AND device_id = ? AND ${open}`).bind(device.userId, event.actor_device_id, event.id),
    // كل ما فتحه الجهاز نفسه من تغييرات يُغلق معه: لا يبقى له أثر مؤجل، ولا تبقى بصمات الأسرار القديمة
    env.DB.prepare(`UPDATE security_events SET status = 'UNDONE', prior = NULL WHERE user_id = ? AND actor_device_id = ? AND status = 'OPEN' AND ${open}`)
      .bind(device.userId, event.actor_device_id, event.id),
  );
  const results = await env.DB.batch(statements);
  // اكتمل الحدث أو أُلغي بين القراءة والكتابة: لم يتغير شيء
  if (!results[results.length - 1]?.meta?.changes) return jsonOut({ error: 'not_undoable' }, 409);
  return jsonOut({ ok: true, undone: true });
}

function parseList(raw: string | null): string[] {
  try { const v = JSON.parse(raw ?? '[]'); return Array.isArray(v) ? v.filter((x) => typeof x === 'string') : []; } catch { return []; }
}

function parsePrior(raw: string | null): { password: Record<string, unknown> | null; pin: Record<string, unknown> | null } | null {
  try { const v = JSON.parse(raw ?? 'null'); return v && typeof v === 'object' ? v : null; } catch { return null; }
}
