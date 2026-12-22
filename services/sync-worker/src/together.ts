/**
 * VANTARA Together على Cloudflare: غرفة واحدة = Durable Object واحد.
 *
 * المسارات (كلها بهوية v2):
 *   POST /v1/together/rooms            {cap, mode, control, media} ← {code}
 *   GET  /v1/together/rooms/:code/ws   ترقية WebSocket. المتصفح لا يضع ترويسة
 *        Authorization على WebSocket، فالتوكن يُقبل أيضًا بروتوكولًا فرعيًا:
 *        new WebSocket(url, ['vantara.together', 'bearer.' + token]).
 *
 * WebSocket Hibernation: الغرفة الخاملة لا تشغل ذاكرة. بيانات العضو في مرفق
 * الاتصال، وإعدادات الغرفة وخطها الزمني في تخزين الكائن، فتعود كما هي بعد السبات.
 */

import { verifyIdentityToken } from '@vantara/domain';
import { bearerFrom } from './session.ts';
import { createSettings, normalizeCode, parseInvitees, parseMedia, roomCode, RoomCore, type Out, type Persisted } from './together-core.ts';
import type { Env } from './types.ts';

// ---- سطح Durable Objects الذي نستعمله فقط (نفس نهج types.ts: بلا workers-types) ----
export interface DOWebSocket {
  send(data: string): void;
  close(code?: number, reason?: string): void;
  serializeAttachment(value: unknown): void;
  deserializeAttachment(): unknown;
}
export interface DOStorage {
  get<T>(key: string): Promise<T | undefined>;
  put(key: string, value: unknown): Promise<void>;
  deleteAll(): Promise<void>;
  setAlarm(at: number): Promise<void>;
  deleteAlarm(): Promise<void>;
}
export interface DOState {
  storage: DOStorage;
  acceptWebSocket(ws: DOWebSocket): void;
  getWebSockets(): DOWebSocket[];
  blockConcurrencyWhile<T>(fn: () => Promise<T>): Promise<T>;
}
export interface DOStub {
  fetch(request: Request): Promise<Response>;
}
export interface DONamespace {
  idFromName(name: string): unknown;
  get(id: unknown): DOStub;
}
declare const WebSocketPair: { new (): { 0: DOWebSocket; 1: DOWebSocket } };

interface Attachment {
  conn: string;
  userId: string;
  /** جهاز الجلسة التي فتحت الاتصال: يُعاد فحصه دوريًا (إلغاء الجهاز أو إيقاف الحساب يغلق الاتصال). */
  deviceId?: string;
  name: string;
  avatarKey: string | null;
  joinedAt: number;
}

const PROTOCOL = 'vantara.together';
/** كل كم يُعاد فحص جهاز الاتصال المفتوح مع رسائله (نفس شروط sessionGate). */
export const REVALIDATE_MS = 5 * 60_000;
/** أطول مدة يبقى فيها اتصال مفتوحًا والقاعدة لا تجيب: بعدها يُغلق إغلاقًا عاديًا فيعيد العميل المحاولة. */
export const REVALIDATE_GRACE_MS = 30 * 60_000;
/** إغلاق نهائي: الجهاز أُلغي أو الحساب أوقف/حُذف. العميل لا يعيد المحاولة. */
export const CLOSE_REVOKED = 4007;
interface GateDB {
  prepare(sql: string): { bind(...v: unknown[]): { first<T>(): Promise<T | null> } };
}
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json; charset=utf-8' } });

export class TogetherRoom {
  private core: RoomCore | null = null;
  private readonly sockets = new Map<string, DOWebSocket>();
  private readonly checkedAt = new Map<string, number>();
  private readonly db: GateDB | null;

  constructor(private readonly state: DOState, env: unknown) {
    this.db = ((env as { DB?: GateDB } | null)?.DB) ?? null;
    void state.blockConcurrencyWhile(async () => {
      const saved = await state.storage.get<Persisted>('room');
      if (!saved) return;
      this.core = new RoomCore(saved);
      for (const ws of state.getWebSockets()) {
        const a = ws.deserializeAttachment() as Attachment | null;
        if (!a) continue;
        this.sockets.set(a.conn, ws);
        this.core.restore(a);
      }
    });
  }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    const now = Date.now();
    if (url.pathname === '/init' && request.method === 'POST') {
      if (this.core) return json({ error: 'exists' }, 409);
      const body = (await request.json()) as { code: string; hostUserId: string; input: Record<string, unknown> | null; allowed: string[] | '*' };
      this.core = RoomCore.create(createSettings(body.input, body.hostUserId, body.code, now, body.allowed), parseMedia(body.input?.['media']), now);
      await this.persist();
      return json({ ok: true });
    }
    if (url.pathname === '/info') {
      if (!this.core) return json({ error: 'gone' }, 404);
      // من في الغرفة وماذا يشاهدون لمن دُعي إليها فقط، لا لأي حساب يعرف الرمز
      if (!this.core.invited(request.headers.get('x-vantara-user') ?? '')) return json({ error: 'uninvited' }, 403);
      // لبطاقة الدعوة في الشات: من داخل الآن، وهل بدأت (فيدخلك على طول في نفس الثانية)
      return json({
        room: this.core.roomView(),
        state: this.core.timeline,
        people: this.core.roster(now).map((r) => ({ userId: r.userId, name: r.name, avatarKey: r.avatarKey, host: r.host, state: r.state })),
      });
    }
    if (url.pathname !== '/ws') return json({ error: 'not_found' }, 404);
    if (request.headers.get('upgrade')?.toLowerCase() !== 'websocket') return json({ error: 'upgrade_required' }, 426);
    const userId = request.headers.get('x-vantara-user')!;

    // الرفض (لا غرفة، أو ممتلئة) يكون داخل WebSocket برمز إغلاق: المتصفح لا يرى
    // حالة HTTP لترقية فاشلة، فكان سيعيد المحاولة بلا نهاية.
    const pair = new WebSocketPair();
    const client = pair[0];
    const server = pair[1];
    const headers: Record<string, string> = {};
    if ((request.headers.get('sec-websocket-protocol') ?? '').split(',').some((p) => p.trim() === PROTOCOL)) {
      headers['sec-websocket-protocol'] = PROTOCOL;
    }
    if (!this.core) {
      this.state.acceptWebSocket(server);
      server.send(JSON.stringify({ t: 'gone' }));
      server.close(4004, 'gone');
      return new Response(null, { status: 101, webSocket: client, headers } as ResponseInit);
    }
    const attachment: Attachment = {
      conn: crypto.randomUUID(),
      userId,
      name: decodeURIComponent(request.headers.get('x-vantara-name') ?? '') || 'صديق',
      avatarKey: request.headers.get('x-vantara-avatar') || null,
      joinedAt: now,
      ...(request.headers.get('x-vantara-device') ? { deviceId: request.headers.get('x-vantara-device')! } : {}),
    };
    this.state.acceptWebSocket(server);
    server.serializeAttachment(attachment);
    this.sockets.set(attachment.conn, server);
    await this.apply(this.core.join(attachment, now));
    return new Response(null, { status: 101, webSocket: client, headers } as ResponseInit);
  }

  async webSocketMessage(ws: DOWebSocket, message: string | ArrayBuffer): Promise<void> {
    if (!this.core || typeof message !== 'string' || message.length > 4096) return;
    const a = ws.deserializeAttachment() as Attachment | null;
    if (!a) return;
    if (!this.sockets.has(a.conn)) this.sockets.set(a.conn, ws);
    if (!(await this.stillAllowed(ws, a))) return;
    let msg: unknown;
    try { msg = JSON.parse(message); } catch { return; }
    if (!msg || typeof msg !== 'object') return;
    const m = msg as Record<string, unknown>;
    await this.apply(this.core.handle(a.conn, m, Date.now()), softMessage(m));
  }

  async webSocketClose(ws: DOWebSocket): Promise<void> {
    await this.drop(ws);
  }

  async webSocketError(ws: DOWebSocket): Promise<void> {
    await this.drop(ws);
  }

  async alarm(): Promise<void> {
    if (!this.core) return;
    if (this.core.dirty) await this.flush();
    for (const [, ws] of [...this.sockets.entries()]) {
      const a = ws.deserializeAttachment() as Attachment | null;
      if (a) await this.stillAllowed(ws, a);
    }
    if (!this.core) return;
    const { out, expired } = this.core.tick(Date.now());
    if (expired) {
      this.core = null;
      await this.state.storage.deleteAll();
      return;
    }
    await this.apply(out);
  }

  /** جهاز الاتصال ما زال موثوقًا وحسابه نشطًا؟ يُفحص كل REVALIDATE_MS مع الرسائل، وإلا يُغلق نهائيًا. */
  private async stillAllowed(ws: DOWebSocket, a: Attachment): Promise<boolean> {
    if (!this.db || !a.deviceId) return true;
    const now = Date.now();
    if (now - (this.checkedAt.get(a.conn) ?? a.joinedAt) < REVALIDATE_MS) return true;
    const gate = await this.db.prepare(
      `SELECT a.lifecycle, a.suspended_at, t.revoked_at, t.device_id AS trusted
         FROM accounts a LEFT JOIN trusted_devices t ON t.device_id = ? AND t.user_id = a.user_id
        WHERE a.user_id = ?`,
    ).bind(a.deviceId, a.userId).first<{ lifecycle: string; suspended_at: number | null; revoked_at: number | null; trusted: string | null }>()
      .catch(() => undefined);
    if (gate === undefined) {
      // تعذّر الفحص الآن: لا يُطرد أحد بسبب عطل مؤقت، ويُعاد في الطلب التالي. لكن ليس بلا نهاية
      if (now - (this.checkedAt.get(a.conn) ?? a.joinedAt) < REVALIDATE_GRACE_MS) return true;
      this.checkedAt.delete(a.conn);
      this.sockets.delete(a.conn);
      try { ws.close(1013, 'recheck'); } catch { /* مغلق أصلًا */ }
      if (this.core) await this.apply(this.core.leave(a.conn, now));
      return false;
    }
    this.checkedAt.set(a.conn, now);
    const allowed = Boolean(gate && gate.lifecycle === 'ACTIVE' && gate.suspended_at == null && gate.trusted != null && gate.revoked_at == null);
    if (allowed) return true;
    this.checkedAt.delete(a.conn);
    this.sockets.delete(a.conn);
    try { ws.close(CLOSE_REVOKED, 'revoked'); } catch { /* مغلق أصلًا */ }
    if (this.core) await this.apply(this.core.leave(a.conn, now));
    return false;
  }

  private async drop(ws: DOWebSocket): Promise<void> {
    const a = ws.deserializeAttachment() as Attachment | null;
    if (!a || !this.core) return;
    // اتصال أُغلق لأن نفس الحساب دخل من جديد: العضو باقٍ باتصاله الجديد
    if (this.sockets.get(a.conn) !== ws && this.sockets.has(a.conn)) return;
    this.sockets.delete(a.conn);
    this.checkedAt.delete(a.conn);
    await this.apply(this.core.leave(a.conn, Date.now()));
  }

  private send(conn: string, data: string): void {
    try { this.sockets.get(conn)?.send(data); } catch { /* اتصال ميت: إغلاقه يصل وحده */ }
  }

  // WT7: تمرير المضيف في «القراءة معًا» يرسل موضعه مرات في الثانية، وكل أمر كان يكتب الغرفة كلها في التخزين (3 ث
  // تمرير = 39 كتابة). الآن ما يتكرر بكثرة (موضع، تقرير، نبض) يُكتب مرة كل SOFT_PERSIST_MS على الأكثر مع كتابة أخيرة
  // مؤجلة لا تضيع، وما سواه (دخول، خروج، مضيف، حلقة) يُكتب فورًا كما كان.
  private readonly throttle = new PersistThrottle(() => this.flush());

  private async flush(): Promise<void> {
    if (!this.core?.dirty) return;
    const core = this.core;
    core.dirty = false;
    // كتابة فشلت لا تُعدّ محفوظة: الرسالة أو المنبه التالي يعيدها
    try { await this.persist(); } catch (error) { core.dirty = true; throw error; }
  }

  private async apply(out: Out[], soft = false): Promise<void> {
    if (!this.core) return;
    for (const o of out) {
      if ('close' in o) {
        const ws = this.sockets.get(o.close);
        this.sockets.delete(o.close);
        this.checkedAt.delete(o.close);
        try { ws?.close(o.code, o.reason); } catch { /* مغلق أصلًا */ }
        continue;
      }
      const data = JSON.stringify(o.msg);
      const targets = o.to === 'all' ? [...this.sockets.keys()] : o.to;
      for (const conn of targets) if (conn !== o.except) this.send(conn, data);
    }
    if (this.core.dirty) await this.throttle.request(soft);
  }

  private async persist(): Promise<void> {
    if (!this.core) return;
    await this.state.storage.put('room', this.core.persisted());
    const next = this.core.nextDeadline();
    if (next != null) await this.state.storage.setAlarm(next);
    else await this.state.storage.deleteAlarm();
  }
}

/** رسائل تتكرر بكثرة ولا يضر تأخير حفظها ثانيتين: موضع القراءة/المشاهدة، وتقارير الأعضاء، والنبض. */
export function softMessage(msg: Record<string, unknown>): boolean {
  return msg['t'] === 'report' || msg['t'] === 'ping' || (msg['t'] === 'cmd' && msg['op'] === 'seek');
}

export const SOFT_PERSIST_MS = 2000;

/**
 * كتابة الغرفة: العاجل فورًا، والمتكرر مرة كل SOFT_PERSIST_MS مع كتابة أخيرة مؤجلة (لا يضيع آخر موضع).
 * أي كتابة عاجلة تلغي المؤجلة لأنها تحمل الحالة كلها.
 */
export class PersistThrottle {
  private last = -Infinity;
  private timer: ReturnType<typeof setTimeout> | null = null;
  constructor(
    private readonly write: () => Promise<void>,
    private readonly now: () => number = Date.now,
    private readonly gap = SOFT_PERSIST_MS,
  ) {}

  async request(soft: boolean): Promise<void> {
    const at = this.now();
    if (soft && at - this.last < this.gap) {
      this.timer ??= setTimeout(() => { this.timer = null; this.run().catch((error) => console.error('together_persist', String(error).slice(0, 200))); }, Math.max(0, this.gap - (at - this.last)));
      return;
    }
    await this.run();
  }

  private async run(): Promise<void> {
    if (this.timer) { clearTimeout(this.timer); this.timer = null; }
    this.last = this.now();
    await this.write();
  }
}

/** التوكن من Authorization أو من البروتوكول الفرعي «bearer.<token>». */
export function togetherToken(request: Request): string | null {
  const header = bearerFrom(request);
  if (header) return header;
  const protocols = (request.headers.get('sec-websocket-protocol') ?? '').split(',').map((p) => p.trim());
  const bearer = protocols.find((p) => p.startsWith('bearer.'));
  return bearer ? bearer.slice('bearer.'.length) || null : null;
}

interface Profile { username: string; display_name: string | null; avatar_key: string | null }

/** يُرجع Response إن كان المسار لـTogether، وإلا null. */
export async function togetherRoute(path: string, request: Request, env: Env, now: number): Promise<Response | null> {
  if (!path.startsWith('/v1/together/')) return null;
  // الهوية قبل أي شيء: طلب بلا جلسة يُرفض، ولا يعرف حتى إن كانت الخدمة متاحة
  const token = togetherToken(request);
  const claims = token ? await verifyIdentityToken(token, env.VANTARA_IDENTITY_SECRET, now) : null;
  if (!claims) return json({ error: 'unauthorized' }, 401);
  // نفس بوابة كل مسار محمي (sessionGate): جهاز ملغى أو حساب موقوف يُرفض فورًا، لا بعد انتهاء التوكن
  const profile = await env.DB.prepare(
    `SELECT a.username, p.display_name, p.avatar_key, a.suspended_at, t.revoked_at, t.device_id AS trusted
       FROM accounts a LEFT JOIN profiles p USING (user_id)
       LEFT JOIN trusted_devices t ON t.device_id = ? AND t.user_id = a.user_id
      WHERE a.user_id = ? AND a.lifecycle = 'ACTIVE'`,
  ).bind(claims.deviceId, claims.userId).first<Profile & { suspended_at: number | null; revoked_at: number | null; trusted: string | null }>();
  if (!profile) return json({ error: 'account_deleted' }, 410);
  if (profile.suspended_at != null) return json({ error: 'account_suspended' }, 403);
  if (profile.trusted == null || profile.revoked_at != null) return json({ error: 'device_revoked' }, 401);
  const ns = env.TOGETHER;
  if (!ns) return json({ error: 'together_unavailable' }, 503);

  if (path === '/v1/together/rooms' && request.method === 'POST') {
    const input = (await request.json().catch(() => null)) as Record<string, unknown> | null;
    const { results } = await env.DB.prepare("SELECT user_id FROM accounts WHERE lifecycle = 'ACTIVE' AND suspended_at IS NULL").all<{ user_id: string }>();
    const allowed = parseInvitees(input?.['invite'], results.map((r) => r.user_id), claims.userId);
    if (!allowed) return json({ error: 'invite_required' }, 400);
    for (let attempt = 0; attempt < 4; attempt++) {
      const code = roomCode();
      const res = await ns.get(ns.idFromName(code)).fetch(new Request('https://room/init', {
        method: 'POST',
        body: JSON.stringify({ code, hostUserId: claims.userId, input, allowed }),
      }));
      if (res.status === 409) continue;
      if (!res.ok) return json({ error: 'room_failed' }, 502);
      return json({ code, invited: allowed });
    }
    return json({ error: 'room_failed' }, 503);
  }

  const m = /^\/v1\/together\/rooms\/([^/]+)(\/ws)?$/.exec(path);
  const code = normalizeCode(m?.[1]);
  if (!m || !code) return json({ error: 'not_found' }, 404);
  const stub = ns.get(ns.idFromName(code));
  if (!m[2]) return stub.fetch(new Request('https://room/info', { headers: { 'x-vantara-user': claims.userId } }));
  const headers = new Headers(request.headers);
  headers.delete('authorization');
  // هوية العضو من الحساب وحده: ترويسة x-vantara-* يرسلها الجهاز لا تصل الغرفة (كانت صورة حساب آخر تمر
  // حين لا صورة لصاحب الحساب)
  const supplied: string[] = [];
  headers.forEach((_value, name) => { if (name.toLowerCase().startsWith('x-vantara-')) supplied.push(name); });
  for (const name of supplied) headers.delete(name);
  headers.set('x-vantara-user', claims.userId);
  headers.set('x-vantara-device', claims.deviceId);
  headers.set('x-vantara-name', encodeURIComponent(profile.display_name || profile.username));
  if (profile.avatar_key) headers.set('x-vantara-avatar', profile.avatar_key);
  return stub.fetch(new Request('https://room/ws', { headers }));
}
