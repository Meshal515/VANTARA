/**
 * مفتاح الترجمة على الخادم (العقد 4): يضعه المالك من التطبيق، ويختار من يستخدمه وبأي سقف.
 *
 * - لا يُقرأ بعد حفظه من أحد، ولا من المالك: آخر أربع خانات وتاريخه وصرفه فقط.
 * - D1 تحمل النص المشفّر وحده. مفتاح التشفير يُشتق (HKDF، غرض خاص) من سر العامل القائم على كل خادم،
 *   ومعرّف الخادم في AAD: صف منقول إلى خادم آخر لا يُفتح ولو تساوى السر.
 * - بقية الكود لا تلمس المفتاح: `translationAccess` ترجع بيئة فيها كلمة نائبة، و`fetch` يضيف المفتاح لعنوان
 *   OpenAI الواحد ويرفض غيره.
 * - المفتاح لمن وضعه: مالك جديد لا يرثه، ويبدأ بلا مفتاح.
 */
import { LUNA_MODEL, LUNA_RESPONSES_URL } from '../../../apps/web/lib/luna-core.js';
import { isOwner } from './accounts.ts';
import { monthOf, translationAllowed } from './translate.ts';
import type { Env } from './types.ts';

export const TRANSLATION_KEY_PATH = '/v1/admin/translation-key';
const CHECK_URL = `https://api.openai.com/v1/models/${LUNA_MODEL}`;
const SEALED = 'sealed-server-key';
const KEY_FORMAT = /^sk-[A-Za-z0-9_-]{20,400}$/;
const DEFAULT_MONTHLY_USD = 5;
const MAX_USD = 1000;
type Fetch = typeof fetch;
type Who = 'me' | 'members' | 'all';
interface KeyRow { ciphertext: string; iv: string; last4: string; saved_at: number; saved_by: string; rejected: string | null; who: Who; monthly_usd: number; member_usd: number | null }

const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } });
const utf8 = new TextEncoder();
const toBase64 = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes));
const fromBase64 = (text: string) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0));

// ───────────── التشفير ─────────────

async function cipherKey(env: Env): Promise<CryptoKey> {
  const secret = await crypto.subtle.importKey('raw', utf8.encode(env.VANTARA_DEVICE_PEPPER), 'HKDF', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    { name: 'HKDF', hash: 'SHA-256', salt: utf8.encode('vantara'), info: utf8.encode('translation-key/v1') },
    secret, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt'],
  );
}
async function boundTo(env: Env) {
  const row = await env.DB.prepare('SELECT server_id FROM server_bootstrap WHERE id = 1').first<{ server_id: string }>().catch(() => null);
  return utf8.encode(`translation-key/v1|${row?.server_id ?? 'unnamed'}`);
}
async function seal(env: Env, key: string): Promise<{ ciphertext: string; iv: string }> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const sealed = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: await boundTo(env) }, await cipherKey(env), utf8.encode(key));
  return { ciphertext: toBase64(new Uint8Array(sealed)), iv: toBase64(iv) };
}
async function unseal(env: Env, row: KeyRow): Promise<string | null> {
  try {
    const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: fromBase64(row.iv), additionalData: await boundTo(env) }, await cipherKey(env), fromBase64(row.ciphertext));
    return new TextDecoder().decode(plain);
  } catch {
    return null;
  }
}

/** الصف إن كان واضعه ما زال مالك هذا الخادم. غيره كأنه غير موجود. */
const keyRow = (env: Env) => env.DB.prepare(
  `SELECT k.* FROM translation_keys k JOIN accounts a ON a.user_id = k.saved_by
    WHERE k.id = 1 AND a.badge = 'owner' AND a.lifecycle = 'ACTIVE' AND a.suspended_at IS NULL`,
).first<KeyRow>();
const markRejected = (env: Env, savedAt: number, reason: string | null) =>
  env.DB.prepare('UPDATE translation_keys SET rejected = ? WHERE id = 1 AND saved_at = ? AND rejected IS NOT ?').bind(reason, savedAt, reason).run().catch(() => null);

// ───────────── من يستخدمه ─────────────

export interface TranslationAccess {
  allowed: boolean;
  /** بيئة معالجات الترجمة: كلمة نائبة مكان المفتاح، وسقوف المالك. */
  env: Env;
  /** يُمرَّر للمعالجات مكان fetch، ولا يخرج به المفتاح إلا إلى OpenAI. */
  fetch: Fetch;
  /** على هذا الخادم مفتاح (من التطبيق أو من أسراره القديمة). */
  mine: boolean;
  managed: boolean;
  owner: boolean;
}

/** يُسأل مع كل طلب ترجمة: إخراج عضو أو تغيير القائمة يسري على الطلب التالي مباشرة. */
export async function translationAccess(env: Env, userId: string, send: Fetch = (...args) => fetch(...args)): Promise<TranslationAccess> {
  const row = await keyRow(env);
  const { OPENAI_API_KEY: legacy, ...rest } = env;
  if (!row) {
    return {
      allowed: await translationAllowed(env, userId), managed: false, owner: false, mine: Boolean(legacy),
      env: legacy ? { ...rest, OPENAI_API_KEY: SEALED } : rest,
      fetch: guarded(send, () => Promise.resolve(legacy ?? null)),
    };
  }
  const member = await env.DB.prepare(
    `SELECT EXISTS (SELECT 1 FROM translation_key_members m WHERE m.user_id = a.user_id) AS listed
       FROM accounts a WHERE a.user_id = ? AND a.lifecycle = 'ACTIVE' AND a.suspended_at IS NULL`,
  ).bind(userId).first<{ listed: number }>();
  const owner = userId === row.saved_by;
  const allowed = Boolean(member) && (owner || row.who === 'all' || (row.who === 'members' && Boolean(member?.listed)));
  return {
    allowed, managed: true, owner, mine: true,
    env: {
      ...rest, OPENAI_API_KEY: SEALED, TRANSLATE_MONTHLY_BUDGET_USD: String(row.monthly_usd),
      ...(row.member_usd !== null && !owner ? { TRANSLATE_MEMBER_BUDGET_USD: String(row.member_usd) } : {}),
    },
    // يُفكّ عند النداء وحده: محفوظ يُقرأ من القاعدة لا يفكّ مفتاحًا
    fetch: guarded(send, async () => {
      const key = allowed ? await unseal(env, row) : null;
      if (allowed && !key) await markRejected(env, row.saved_at, 'key_unreadable');
      return key;
    }, async (response) => {
      let reason: string | null = null;
      if (response.status === 401) reason = 'key_rejected';
      else if (response.status === 429) {
        const error = await response.clone().json().then((b) => (b as { error?: { code?: string; type?: string } }).error).catch(() => null);
        if (error?.code !== 'insufficient_quota' && error?.type !== 'insufficient_quota') return;
        reason = 'key_no_credit';
      } else if (!response.ok) return;
      if (reason !== row.rejected) await markRejected(env, row.saved_at, reason);
    }),
  };
}

/** لا مضيف ولا مسار إلا واحد، ولا ترويسة تفويض إلا هذه. ما يُرمى لا يحمل المفتاح. */
function guarded(send: Fetch, keyOf: () => Promise<string | null>, seen: (response: Response) => Promise<void> = async () => {}): Fetch {
  return (async (url: Parameters<Fetch>[0], init?: RequestInit) => {
    if (url !== LUNA_RESPONSES_URL) throw new Error('translation_host_refused');
    const key = await keyOf();
    if (!key) return reply({ error: { code: 'invalid_api_key' } }, 401);
    const response = await send(LUNA_RESPONSES_URL, { ...init, redirect: 'manual', headers: { 'content-type': 'application/json', authorization: `Bearer ${key}` } });
    await seen(response);
    return response;
  }) as Fetch;
}

// ───────────── لوحة المالك ─────────────

/** فحص بلا كلفة: قراءة وصف النموذج. الرصيد المنتهي لا يظهر هنا، بل مع أول ترجمة (`rejected`). */
async function checkKey(key: string, send: Fetch): Promise<string | null> {
  try {
    const response = await send(CHECK_URL, { headers: { authorization: `Bearer ${key}` }, redirect: 'manual', signal: AbortSignal.timeout(10_000) });
    if (response.ok) return null;
    if ([401, 403, 404].includes(response.status)) return 'key_rejected';
    const body = (await response.json().catch(() => null)) as { error?: { code?: string } } | null;
    return response.status === 429 && body?.error?.code === 'insufficient_quota' ? 'key_no_credit' : 'key_check_failed';
  } catch {
    return 'key_check_failed';
  }
}

async function describe(env: Env, now: number): Promise<Response> {
  const row = await keyRow(env);
  if (!row) return reply({ set: false, encryption: true });
  const month = monthOf(now);
  const [members, spend, total] = await env.DB.batch([
    env.DB.prepare("SELECT m.user_id AS userId FROM translation_key_members m JOIN accounts a ON a.user_id = m.user_id AND a.lifecycle = 'ACTIVE' ORDER BY m.added_at, m.user_id"),
    env.DB.prepare(
      `SELECT s.user_id AS userId, COALESCE(p.display_name, a.username) AS name, s.usd, s.pages FROM translation_member_spend s
         JOIN accounts a ON a.user_id = s.user_id LEFT JOIN profiles p ON p.user_id = s.user_id
        WHERE s.month = ? AND (s.usd > 0 OR s.pages > 0) ORDER BY s.usd DESC LIMIT 100`,
    ).bind(month),
    env.DB.prepare('SELECT usd FROM translation_spend WHERE month = ?').bind(month),
  ]);
  return reply({
    set: true, encryption: true, last4: row.last4, savedAt: row.saved_at, rejected: row.rejected, who: row.who,
    members: ((members?.results ?? []) as Array<{ userId: string }>).map((m) => m.userId),
    monthlyUsd: row.monthly_usd, memberUsd: row.member_usd,
    spentUsd: Number((total?.results?.[0] as { usd?: number } | undefined)?.usd ?? 0),
    spend: spend?.results ?? [],
  });
}

const money = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) && v >= 0.01 && v <= MAX_USD ? Math.round(v * 100) / 100 : null);

/** `/v1/admin/translation-key`: خلف جلسة المالك وإثبات الملكية (`owner-proof.ts`)، والشارة تُفحص هنا أيضًا. */
export async function handleTranslationKey(request: Request, env: Env, userId: string, now: number, send: Fetch = (...args) => fetch(...args)): Promise<Response> {
  if (!(await isOwner(env, userId))) return reply({ error: 'owner_only' }, 403);
  if (request.method === 'GET') return describe(env, now);
  if (request.method === 'DELETE') {
    await env.DB.batch([env.DB.prepare('DELETE FROM translation_keys'), env.DB.prepare('DELETE FROM translation_key_members')]);
    return reply({ set: false, encryption: true });
  }
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body || typeof body !== 'object') return reply({ error: 'bad_request' }, 400);

  if (request.method === 'POST') {
    const key = typeof body['key'] === 'string' ? body['key'].trim() : '';
    if (!KEY_FORMAT.test(key)) return reply({ error: 'key_format' }, 400);
    const problem = await checkKey(key, send);
    if (problem) return reply({ error: problem }, problem === 'key_check_failed' ? 502 : 400);
    const { ciphertext, iv } = await seal(env, key);
    // استبدال المفتاح يُبقي قائمته وسقوفه إن كان الواضع نفسه. مالك جديد يبدأ من «أنا فقط»
    const current = await keyRow(env);
    const kept = current?.saved_by === userId ? current : null;
    await env.DB.batch([
      ...(kept ? [] : [env.DB.prepare('DELETE FROM translation_key_members')]),
      env.DB.prepare(
        `INSERT OR REPLACE INTO translation_keys (id, ciphertext, iv, last4, saved_at, saved_by, rejected, who, monthly_usd, member_usd)
         VALUES (1, ?, ?, ?, ?, ?, NULL, ?, ?, ?)`,
      ).bind(ciphertext, iv, key.slice(-4), now, userId, kept?.who ?? 'me', kept?.monthly_usd ?? DEFAULT_MONTHLY_USD, kept?.member_usd ?? null),
    ]);
    return describe(env, now);
  }

  if (request.method === 'PATCH') {
    const row = await keyRow(env);
    if (!row) return reply({ error: 'key_not_set' }, 409);
    const who = body['who'] === undefined ? row.who : (['me', 'members', 'all'] as const).find((w) => w === body['who']);
    const monthly = body['monthlyUsd'] === undefined ? row.monthly_usd : money(body['monthlyUsd']);
    const member = body['memberUsd'] === undefined ? row.member_usd : body['memberUsd'] === null ? null : money(body['memberUsd']);
    const list = body['members'];
    if (!who || monthly === null || (member === null && body['memberUsd'] !== undefined && body['memberUsd'] !== null)
      || (list !== undefined && (!Array.isArray(list) || list.length > 200 || !list.every((id) => typeof id === 'string')))) return reply({ error: 'bad_request' }, 400);
    await env.DB.batch([
      env.DB.prepare('UPDATE translation_keys SET who = ?, monthly_usd = ?, member_usd = ? WHERE id = 1').bind(who, monthly, member),
      ...(list === undefined ? [] : [
        env.DB.prepare('DELETE FROM translation_key_members'),
        env.DB.prepare(
          `INSERT INTO translation_key_members (user_id, added_at)
           SELECT user_id, ? FROM accounts WHERE lifecycle = 'ACTIVE' AND user_id IN (SELECT value FROM json_each(?))`,
        ).bind(now, JSON.stringify(list)),
      ]),
    ]);
    return describe(env, now);
  }
  return reply({ error: 'method' }, 405);
}
