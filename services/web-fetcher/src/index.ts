/**
 * جالب الويب — للـPWA وحدها (docs/PWA.md).
 *
 * المتصفح لا يقدر يطلب مواقع المصادر مباشرة: لا تسمح له (CORS)، ولا يضبط
 * `Referer` الذي تشترطه مضيفات الصور والفيديو. هذا الـWorker يطلبها نيابةً عنه:
 *
 *   POST /v1/fetch   صفحة أو JSON (GET/POST) بترويسات وكوكيز يمرّرها المصدر.
 *   POST /v1/grant   إذن قصير للوسائط (12 ساعة).
 *   GET  /v1/media   صورة أو فيديو أو قائمة HLS بالإذن (Range مدعوم).
 *   GET  /health     حيّ؟  ·  GET /health/hosts?h=…  هل يصل الجالب لمواقعنا؟
 *
 * لا يحلّل HTML ولا يعرف مصدرًا: المحركات تعمل في المتصفح (DOMParser)، فهنا
 * لا شيء يستهلك وقت المعالج المحدود (10ms في الخطة المجانية) غير التمرير.
 * والـAPK لا يناديه أبدًا: له محرّكه الأصلي.
 */

import { verifyIdentityToken } from '@vantara/domain';
import allowJson from '../../../apps/web/pwa/sources/allow.json';
import { hostAllowed, parseTarget, targetAllowed, redirectAllowed, type AllowList } from './allow.ts';
import { mintGrant, verifyGrant } from './grant.ts';
import { browserFallback, type BrowserEnv } from './browser.ts';
import { isPlaylist, rewritePlaylist } from './hls.ts';

export interface Env extends BrowserEnv {
  VANTARA_IDENTITY_SECRET: string;
  ALLOWED_ORIGINS?: string;
  /**
   * «جسرك الخاص» (خطة فانتارا بلا خادمنا): نسخة ينشرها المستخدم في حساب Cloudflare الخاص به. المفتاح سر بين متصفحه
   * وجسره، يغني عن حساب فانتارا وعن خادمنا: المحتوى يمر عبر حسابه هو لا حسابنا. 24 حرفًا على الأقل.
   */
  VANTARA_BRIDGE_KEY?: string;
}

/** سر التوقيع: مفتاح الجسر الخاص إن وُجد، وإلا سر هوية فانتارا. */
const signingSecret = (env: Env): string => (bridgeMode(env) ? env.VANTARA_BRIDGE_KEY! : env.VANTARA_IDENTITY_SECRET);
const bridgeMode = (env: Env): boolean => typeof env.VANTARA_BRIDGE_KEY === 'string' && env.VANTARA_BRIDGE_KEY.length >= 24;

/** مقارنة بزمن ثابت: لا يُستنتج المفتاح من توقيت الرد. */
function sameSecret(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/** أصل واجهة فانتارا الرسمي: الجسر الخاص يقبله افتراضيًا (ويضيف المستخدم غيره في ALLOWED_ORIGINS). */
const VANTARA_WEB_ORIGINS = ['https://vantara-bcf.pages.dev', 'https://localhost', 'capacitor://localhost', 'vantara://app'];

/** ترويسات من المصدر تمرّ للعميل باسم x-vf-h-<الاسم>. */
const PASSED_HEADERS = ['x-videa-xs'];
const ALLOW: AllowList = allowJson;

/** متصفح جوال حقيقي: بعض المواقع ترفض وكيلًا لا يشبه متصفحًا. */
export const USER_AGENT =
  'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/129.0.0.0 Mobile Safari/537.36';

/**
 * هوية التطبيق الصريحة لمن يطلبها: واجهة MangaDex الرسمية وخوادم صورها ترد على هوية متصفح بتحويل لصفحة فحص
 * الآليين («إن لم تكن متصفحًا فلا ترسل هوية متصفح»)، فكانت MangaDex ميتة في الويب وويندوز. بهوية صريحة تجيب.
 */
export const APP_AGENT = 'VANTARA/1.0 (+https://github.com/Meshal515/VANTARA)';
export const wantsAppAgent = (host: string): boolean =>
  /^(?:api|uploads)\.mangadex\.org$/i.test(host) || /\.mangadex\.network$/i.test(host);

const UPSTREAM_TIMEOUT_MS = 25_000;
/** ميزانية العملية كلها بتحويلاتها: ست قفزات بطيئة كانت تصل إلى قرابة ثلاث دقائق. */
const UPSTREAM_TOTAL_MS = 45_000;
/** الطلب كاملًا بالبايتات (body وترويسات وكوكيز)، يُقطع أثناء القراءة لا بعدها. */
const MAX_REQUEST_BYTES = 256 * 1024;
/** صفحة تحدٍّ تُقرأ لمعرفة نوعها. */
const MAX_CHALLENGE_BYTES = 2 * 1024 * 1024;
const MAX_REDIRECTS = 6;
const MAX_BODY_FOR_POST = 64 * 1024;
/** حدّ لطيف لكل مستخدم في الدقيقة داخل نفس النسخة؛ يمنع حلقة خاطئة من الاستنزاف. */
const PER_MINUTE = 900;

const FORWARDED = [
  'referer',
  'origin',
  'accept',
  'content-type',
  'x-requested-with',
  'accept-language',
  // Laravel (WitAnime): طلبات السيرفرات تحمل رمز CSRF من الصفحة
  'x-csrf-token',
  // MegaMax (Inertia): قائمة المرايا تُطلب بهذه الترويسات
  'x-inertia',
  'x-inertia-version',
  'x-inertia-partial-component',
  'x-inertia-partial-data',
] as const;

/**
 * الوسائط (صور وفيديو) تأتي من شبكات توزيع تتبدّل أسماؤها (mp4upload، lulustream…)
 * فلا تُحصر في قائمة. لذلك `/v1/media` يقبل أي مضيف عام (حراسة SSRF كما هي) لكن
 * لا يمرّر إلا وسائط: صفحة HTML أو JSON لا تخرج منه أبدًا، فلا يصير proxy مفتوحًا
 * لتصفح المواقع. والطلب يحتاج إذنًا (مستخدم مسجّل) وحدًّا في الدقيقة.
 */
const ANY_PUBLIC_HOST: AllowList = { hosts: [], any: true };
const NOT_MEDIA = /^(text\/html|application\/(json|xml|xhtml|javascript)|text\/(xml|javascript))/i;

// ───────────────────────── CORS ─────────────────────────

function allowedOrigins(env: Env): string[] {
  const listed = (env.ALLOWED_ORIGINS ?? '').split(',').map((s) => s.trim()).filter(Boolean);
  return bridgeMode(env) ? [...new Set([...listed, ...VANTARA_WEB_ORIGINS])] : listed;
}

function corsHeaders(request: Request, env: Env): Record<string, string> {
  const origin = request.headers.get('origin');
  if (!origin || !allowedOrigins(env).includes(origin)) return {};
  return {
    'access-control-allow-origin': origin,
    'access-control-allow-methods': 'GET, POST, OPTIONS',
    'access-control-allow-headers': 'authorization, content-type, range',
    'access-control-expose-headers': `x-vf-status, x-vf-url, x-vf-set-cookie, x-vf-challenge, x-vf-location, ${PASSED_HEADERS.map((h) => `x-vf-h-${h}`).join(', ')}, content-range, accept-ranges, content-length`,
    'access-control-max-age': '86400',
    vary: 'Origin',
  };
}

function json(status: number, body: unknown, cors: Record<string, string>): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...cors },
  });
}

// ───────────────────────── الهوية والحدود ─────────────────────────

async function bearerUser(request: Request, env: Env): Promise<string | null> {
  const header = request.headers.get('authorization') ?? '';
  const token = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
  if (!token) return null;
  // الجسر الخاص: مفتاحه وحده يكفي (مستخدم واحد هو صاحب الحساب)، بلا حساب فانتارا
  if (bridgeMode(env)) return sameSecret(token, env.VANTARA_BRIDGE_KEY!) ? 'bridge-owner' : null;
  const claims = await verifyIdentityToken(token, env.VANTARA_IDENTITY_SECRET);
  return claims?.userId ?? null;
}

const windows = new Map<string, { minute: number; count: number }>();
export function overLimit(userId: string, now = Date.now()): boolean {
  const minute = Math.floor(now / 60_000);
  const w = windows.get(userId);
  if (!w || w.minute !== minute) {
    windows.set(userId, { minute, count: 1 });
    if (windows.size > 500) for (const [k, v] of windows) if (v.minute !== minute) windows.delete(k);
    return false;
  }
  w.count += 1;
  return w.count > PER_MINUTE;
}

// ───────────────────────── الجلب من المصدر ─────────────────────────

export class FetchFailure extends Error {
  constructor(
    readonly code: 'host_not_allowed' | 'foreign_redirect' | 'too_many_redirects' | 'upstream_timeout' | 'upstream_error',
    readonly detail: string = '',
  ) {
    super(code);
  }
}

interface UpstreamInit {
  method: 'GET' | 'POST';
  headers: Headers;
  body?: string | undefined;
  /** كوكيز من المصدر نفسه (`a=1; b=2`): بعض المواقع تربط الطلب بكوكي الصفحة. */
  cookies?: string | undefined;
  range?: string | null | undefined;
  /** لا يتبع التحويل: يرجع 3xx كما هو (بوابات تحوّل إلى مشغّل على موقع آخر). */
  follow?: boolean | undefined;
}

/** كوكيز الرد بلا خصائصها (`name=value` فقط). */
function cookiePairs(response: Response): string[] {
  const all = typeof (response.headers as Headers & { getSetCookie?: () => string[] }).getSetCookie === 'function'
    ? (response.headers as Headers & { getSetCookie: () => string[] }).getSetCookie()
    : (response.headers.get('set-cookie') ?? '').split(/,(?=\s*[^;,=\s]+=)/);
  return all.map((c) => c.split(';')[0]?.trim() ?? '').filter((c) => c.includes('='));
}

function mergeCookies(base: string | undefined, add: string[]): string | undefined {
  const jar = new Map<string, string>();
  for (const pair of [...(base ?? '').split(';'), ...add]) {
    const p = pair.trim();
    const i = p.indexOf('=');
    if (i > 0) jar.set(p.slice(0, i), p.slice(i + 1));
  }
  return jar.size ? [...jar].map(([k, v]) => `${k}=${v}`).join('; ') : undefined;
}

/**
 * يجلب ويتبع التحويلات يدويًا: كل قفزة يجب أن تكون في القائمة، وإلا
 * `foreign_redirect` باسم الوجهة (نفس «المصدر حوّل إلى موقع غريب» في الـAPK).
 */
export async function upstream(target: URL, init: UpstreamInit, list: AllowList, fetchImpl: typeof fetch = fetch) {
  let url = target;
  let previousHost = target.hostname;
  let method = init.method;
  let body = init.body;
  let cookies = init.cookies;
  const collected: string[] = [];
  const deadline = Date.now() + UPSTREAM_TOTAL_MS;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
    // كل قفزة تمرّ بحراسة SSRF (لا IP ولا localhost) حتى لو كانت القائمة «أي مضيف»
    if (!parseTarget(url.toString())) throw new FetchFailure(hop === 0 ? 'host_not_allowed' : 'foreign_redirect', url.hostname);
    if (!list.any && !hostAllowed(url.hostname, list)) throw new FetchFailure(hop === 0 ? 'host_not_allowed' : 'foreign_redirect', url.hostname);
    if (hop > 0 && !list.any && !redirectAllowed(previousHost, url.hostname, list)) throw new FetchFailure('foreign_redirect', url.hostname);
    const headers = new Headers(init.headers);
    if (!headers.has('user-agent')) headers.set('user-agent', wantsAppAgent(url.hostname) ? APP_AGENT : USER_AGENT);
    if (!headers.has('accept-language')) headers.set('accept-language', 'ar,en;q=0.8');
    // رمز CSRF سر بين الصفحة وموقعها: لا يخرج مع تحويل إلى موقع آخر
    if (url.origin !== target.origin) headers.delete('x-csrf-token');
    if (cookies) headers.set('cookie', cookies);
    if (init.range) headers.set('range', init.range);
    let response: Response;
    try {
      response = await fetchImpl(url.toString(), {
        method,
        headers,
        body: method === 'POST' && body !== undefined ? body : null,
        redirect: 'manual',
        signal: AbortSignal.timeout(Math.max(1, Math.min(UPSTREAM_TIMEOUT_MS, deadline - Date.now()))),
      });
    } catch (error) {
      const name = (error as { name?: string })?.name;
      throw new FetchFailure(name === 'TimeoutError' || name === 'AbortError' ? 'upstream_timeout' : 'upstream_error', String((error as Error)?.message ?? error).slice(0, 200));
    }
    const fresh = cookiePairs(response);
    collected.push(...fresh);
    const location = response.headers.get('location');
    if (response.status >= 300 && response.status < 400 && location && init.follow !== false) {
      let next: URL;
      try {
        next = new URL(location, url);
      } catch {
        return { response, finalUrl: url, setCookies: collected };
      }
      if (next.protocol !== 'https:' && next.protocol !== 'http:') return { response, finalUrl: url, setCookies: collected };
      // كوكيز القفزة تتبع الطلب داخل نفس الموقع فقط
      cookies = next.hostname === url.hostname ? mergeCookies(cookies, fresh) : undefined;
      // 303 دائمًا GET؛ و301/302 بعد POST كذلك كما تفعل المتصفحات
      if (response.status === 303 || ((response.status === 301 || response.status === 302) && method === 'POST')) {
        method = 'GET';
        body = undefined;
      }
      previousHost = url.hostname;
      url = next;
      continue;
    }
    return { response, finalUrl: url, setCookies: collected };
  }
  throw new FetchFailure('too_many_redirects', url.hostname);
}

/** صفحة تحدٍّ من Cloudflare؟ `js` يُحلّ بلا إنسان أحيانًا، و`interactive` يحتاج إنسانًا. */
export function challengeOf(status: number, text: string): 'none' | 'js' | 'interactive' {
  if (status !== 403 && status !== 503 && status !== 429) return 'none';
  if (/cf-turnstile|challenges\.cloudflare\.com\/turnstile/i.test(text)) return 'interactive';
  if (/just a moment|cf-chl|challenge-platform|cf_chl_opt/i.test(text)) return 'js';
  return 'none';
}

// ───────────────────────── المسارات ─────────────────────────

async function handleFetch(request: Request, env: Env, cors: Record<string, string>, fetchImpl: typeof fetch): Promise<Response> {
  const userId = await bearerUser(request, env);
  if (!userId) return json(401, { error: 'unauthorized' }, cors);
  if (overLimit(userId)) return json(429, { error: 'rate_limited' }, cors);

  let input: {
    url?: unknown;
    method?: unknown;
    headers?: unknown;
    body?: unknown;
    cookies?: unknown;
    follow?: unknown;
  };
  try {
    const raw = await readTextBounded(request, MAX_REQUEST_BYTES);
    if (raw === null) return json(413, { error: 'body_too_large' }, cors);
    input = JSON.parse(raw) as typeof input;
    if (!input || typeof input !== 'object') return json(400, { error: 'bad_request' }, cors);
  } catch {
    return json(400, { error: 'bad_request' }, cors);
  }
  const target = targetAllowed(input.url, ALLOW);
  if (!target) return json(403, { error: 'host_not_allowed', host: safeHost(input.url) }, cors);
  const method = input.method === 'POST' ? 'POST' : 'GET';
  const body = typeof input.body === 'string' ? input.body : undefined;
  if (body && body.length > MAX_BODY_FOR_POST) return json(413, { error: 'body_too_large' }, cors);

  const headers = new Headers();
  try {
  if (input.headers && typeof input.headers === 'object') {
    for (const name of FORWARDED) {
      const value = (input.headers as Record<string, unknown>)[name];
      if (typeof value === 'string' && value.length < 2048) headers.set(name, value);
    }
  }
  } catch {
    return json(400, { error: 'bad_header' }, cors); // قيمة لا تصلح ترويسة
  }
  const cookies = typeof input.cookies === 'string' && input.cookies.length < 8192 ? input.cookies : undefined;

  try {
    const { response, finalUrl, setCookies } = await upstream(target, { method, headers, body, cookies, follow: input.follow !== false }, ALLOW, fetchImpl);
    const out = new Headers(cors);
    out.set('content-type', response.headers.get('content-type') ?? 'application/octet-stream');
    out.set('cache-control', 'no-store');
    // صفحة موقع آخر لا تعمل كصفحة على نطاق الجالب
    out.set('x-content-type-options', 'nosniff');
    out.set('content-security-policy', 'sandbox');
    out.set('x-vf-status', String(response.status));
    out.set('x-vf-url', finalUrl.toString());
    if (setCookies.length) out.set('x-vf-set-cookie', encodeURIComponent(JSON.stringify(setCookies)));
    // ترويسات قليلة يحتاجها محرك بعينه (Videa: مفتاح فك XML)، لا كل ترويسات المصدر
    for (const name of PASSED_HEADERS) {
      const value = response.headers.get(name);
      if (value && value.length < 512) out.set(`x-vf-h-${name}`, value);
    }
    const location = response.headers.get('location');
    if (location && response.status >= 300 && response.status < 400) {
      try { out.set('x-vf-location', new URL(location, finalUrl).toString()); } catch { /* malformed upstream location */ }
    }
    // صفحة تحدٍّ قصيرة: نقرؤها لنقول نوعها، والباقي يمرّ تيارًا بلا قراءة
    if ([403, 429, 503].includes(response.status) && (response.headers.get('content-type') ?? '').includes('html')) {
      const text = await readTextBounded(response, MAX_CHALLENGE_BYTES);
      if (text === null) return json(502, { error: 'upstream_error', detail: 'challenge_too_large' }, cors);
      const challenge = challengeOf(response.status, text);
      if (challenge !== 'none') {
        const rendered = await browserFallback(env, userId, {url:target.toString(),method,body,headers,follow:input.follow !== false}, fetchImpl);
        if (rendered) {
          out.set('x-vf-status',String(rendered.status)); out.set('x-vf-url',rendered.url);
          out.set('content-type',rendered.type || 'text/html; charset=utf-8');
          out.delete('x-vf-set-cookie');
          out.delete('x-vf-location'); // كان لرد التحدي لا للصفحة المسلَّمة
          if (rendered.location) {
            try { out.set('x-vf-location', new URL(rendered.location, rendered.url).toString()); } catch { /* malformed location */ }
          }
          return new Response(rendered.text,{status:200,headers:out});
        }
      }
      out.set('x-vf-challenge', challenge);
      return new Response(text, { status: 200, headers: out });
    }
    return new Response(response.body, { status: 200, headers: out });
  } catch (error) {
    if (error instanceof FetchFailure) {
      const status = error.code === 'upstream_timeout' ? 504 : error.code === 'upstream_error' ? 502 : 403;
      return json(status, { error: error.code, detail: error.detail }, cors);
    }
    return json(502, { error: 'upstream_error' }, cors);
  }
}

async function readTextBounded(response: { body: ReadableStream<Uint8Array> | null }, maxBytes: number): Promise<string | null> {
  if (!response.body) return '';
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let total = 0;
  let text = '';
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel().catch(() => {});
        return null;
      }
      text += decoder.decode(value, { stream: true });
    }
    text += decoder.decode();
    return text;
  } finally {
    reader.releaseLock();
  }
}

function safeHost(raw: unknown): string | null {
  try {
    return typeof raw === 'string' ? new URL(raw).hostname : null;
  } catch {
    return null;
  }
}

async function handleGrant(request: Request, env: Env, cors: Record<string, string>): Promise<Response> {
  const userId = await bearerUser(request, env);
  if (!userId) return json(401, { error: 'unauthorized' }, cors);
  return json(200, await mintGrant(userId, signingSecret(env)), cors);
}

/** صورة أو فيديو أو قائمة HLS بإذن في الرابط (`<img>`/`<video>` لا يرسلان ترويسات). */
async function handleMedia(request: Request, env: Env, cors: Record<string, string>, fetchImpl: typeof fetch): Promise<Response> {
  const params = new URL(request.url).searchParams;
  const userId = await verifyGrant(params.get('g'), signingSecret(env));
  if (!userId) return json(401, { error: 'unauthorized' }, cors);
  if (overLimit(userId)) return json(429, { error: 'rate_limited' }, cors);
  const target = parseTarget(params.get('u'));
  if (!target) return json(403, { error: 'host_not_allowed', host: safeHost(params.get('u')) }, cors);
  const referer = params.get('r');
  const headers = new Headers({ accept: request.headers.get('accept') ?? '*/*' });
  if (referer && /^https?:\/\//.test(referer)) headers.set('referer', referer);

  try {
    const { response, finalUrl } = await upstream(target, { method: 'GET', headers, range: request.headers.get('range') }, ANY_PUBLIC_HOST, fetchImpl);
    const rawType = (response.headers.get('content-type') ?? '').split(';')[0]?.trim().toLowerCase() ?? '';
    const isHtmlOrScript =
      rawType === 'text/html' ||
      rawType === 'application/xhtml+xml' ||
      rawType === 'image/svg+xml' ||
      rawType === 'application/xml' ||
      rawType === 'text/xml' ||
      rawType === 'text/javascript' ||
      rawType === 'application/javascript' ||
      rawType === 'application/x-javascript';
    if (isHtmlOrScript) {
      void response.body?.cancel?.().catch(() => {});
      return json(415, { error: 'not_media', status: response.status }, cors);
    }
    const playlist = isPlaylist(response.headers.get('content-type'), finalUrl.toString());
    const allowedMedia =
      playlist ||
      /^image\/(jpeg|jpg|png|webp|gif|avif|bmp|x-icon)$/.test(rawType) ||
      rawType.startsWith('video/') ||
      rawType.startsWith('audio/') ||
      rawType === 'application/octet-stream' ||
      rawType === 'binary/octet-stream' ||
      rawType === 'text/vtt' ||
      rawType === 'application/x-subrip' ||
      (rawType === '' && !NOT_MEDIA.test(response.headers.get('content-type') ?? ''));
    if (!allowedMedia) {
      void response.body?.cancel?.().catch(() => {});
      return json(415, { error: 'not_media', status: response.status }, cors);
    }
    const out = new Headers(cors);
    for (const name of ['content-type', 'content-length', 'content-range', 'accept-ranges', 'last-modified', 'etag']) {
      const value = response.headers.get(name);
      if (value) out.set(name, value);
    }
    out.set('x-content-type-options', 'nosniff');
    out.set('content-security-policy', 'sandbox');
    if (playlist && response.ok) {
      const MAX_PLAYLIST_BYTES = 2 * 1024 * 1024;
      const declaredLen = Number(response.headers.get('content-length') ?? '0');
      if (declaredLen > MAX_PLAYLIST_BYTES) {
        void response.body?.cancel?.().catch(() => {});
        return json(413, { error: 'playlist_too_large' }, cors);
      }
      const text = await readTextBounded(response, MAX_PLAYLIST_BYTES);
      if (text === null) return json(413, { error: 'playlist_too_large' }, cors);
      if (!text.trimStart().startsWith('#EXTM3U')) {
        return json(415, { error: 'not_media', status: response.status }, cors);
      }
      const self = new URL(request.url);
      const wrap = (absolute: string) => {
        const next = new URL('/v1/media', self.origin);
        next.searchParams.set('u', absolute);
        if (referer) next.searchParams.set('r', referer);
        next.searchParams.set('g', params.get('g') ?? '');
        return next.toString();
      };
      out.set('content-type', 'application/vnd.apple.mpegurl');
      // الجسم أُعيدت كتابته: وصف الأصل لا ينطبق عليه
      for (const name of ['content-length', 'content-range', 'accept-ranges', 'etag', 'last-modified']) out.delete(name);
      out.set('cache-control', 'no-store');
      return new Response(rewritePlaylist(text, finalUrl.toString(), wrap), { status: 200, headers: out });
    }
    // الصور تبقى في المتصفح؛ الفيديو لا يُخزَّن هنا ولا هناك
    const type = response.headers.get('content-type') ?? '';
    out.set('cache-control', type.startsWith('image/') && response.ok ? 'private, max-age=604800, immutable' : 'no-store');
    return new Response(response.body, { status: response.status, headers: out });
  } catch (error) {
    if (error instanceof FetchFailure) {
      return json(error.code === 'upstream_timeout' ? 504 : error.code === 'upstream_error' ? 502 : 403, { error: error.code, detail: error.detail }, cors);
    }
    return json(502, { error: 'upstream_error' }, cors);
  }
}

/**
 * هل يصل الجالب لمواقعنا؟ (محمي بالمصادقة وحدّ المعدل، لمضيفات القائمة وحدها).
 */
async function handleHosts(request: Request, env: Env, cors: Record<string, string>, fetchImpl: typeof fetch): Promise<Response> {
  const user = await bearerUser(request, env);
  if (!user) return json(401, { error: 'unauthorized' }, cors);
  if (overLimit(`hosts:${user}`)) return json(429, { error: 'rate_limited' }, cors);
  const asked = (new URL(request.url).searchParams.get('h') ?? '').split(',').map((h) => h.trim()).filter(Boolean).slice(0, 12);
  const results = await Promise.all(
    asked.map(async (host) => {
      const target = targetAllowed(`https://${host}/`, ALLOW);
      if (!target) return { host, error: 'host_not_allowed' };
      const started = Date.now();
      try {
        const { response, finalUrl } = await upstream(target, { method: 'GET', headers: new Headers({ accept: 'text/html' }) }, ALLOW, fetchImpl);
        const text = ((await readTextBounded(response, MAX_CHALLENGE_BYTES)) ?? '').slice(0, 20_000);
        return { host, status: response.status, finalHost: finalUrl.hostname, challenge: challengeOf(response.status, text), ms: Date.now() - started };
      } catch (error) {
        return { host, error: error instanceof FetchFailure ? error.code : 'upstream_error', detail: error instanceof FetchFailure ? error.detail : undefined, ms: Date.now() - started };
      }
    }),
  );
  return json(200, { checkedAt: new Date().toISOString(), results }, cors);
}

export function createHandler(fetchImpl: typeof fetch = fetch) {
  return async function handle(request: Request, env: Env): Promise<Response> {
    const cors = corsHeaders(request, env);
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
    const { pathname } = new URL(request.url);
    if (!env.VANTARA_IDENTITY_SECRET && !bridgeMode(env) && (pathname.startsWith('/v1/') || pathname === '/health/hosts')) return json(503, { error: 'not_configured' }, cors);
    if (pathname === '/v1/fetch' && request.method === 'POST') return handleFetch(request, env, cors, fetchImpl);
    if (pathname === '/v1/grant' && request.method === 'POST') return handleGrant(request, env, cors);
    if (pathname === '/v1/media' && request.method === 'GET') return handleMedia(request, env, cors, fetchImpl);
    if (pathname === '/health/hosts' && request.method === 'GET') return handleHosts(request, env, cors, fetchImpl);
    // `bridge`: الواجهة تعرف أنها تكلم جسرًا خاصًا يعمل (فحص الاتصال في الإعدادات)
    if (pathname === '/health') return json(200, { ok: true, hosts: ALLOW.hosts.length, bridge: bridgeMode(env) }, cors);
    return json(404, { error: 'not_found' }, cors);
  };
}

export default { fetch: createHandler() };
