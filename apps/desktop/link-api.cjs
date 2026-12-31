/** طلبات الحسابات المرتبطة (lib/link/services.js) من العملية الرئيسية. القواعد نفسها في LinkApiPlugin.kt: مضيفات الخدمات وحدها، ولا إزالة. */
const MAX_BODY = 2 * 1024 * 1024, MAX_REPLY = 24 * 1024 * 1024;
const HEADERS = new Set(['accept', 'authorization', 'trakt-api-version', 'trakt-api-key']);
const ROUTES = [
  ['graphql.anilist.co', 'POST', /^\/?$/],
  ['myanimelist.net', 'POST', /^\/v1\/oauth2\/token$/],
  ['api.myanimelist.net', 'GET', /^\/v2\/users\/@me(?:\/(?:anime|manga)list)?$/],
  ['api.myanimelist.net', 'PUT', /^\/v2\/(?:anime|manga)\/\d+\/my_list_status$/],
  ['auth.trakt.tv', 'POST', /^\/oauth\/(?:device\/code|device\/token|token)$/],
  ['api.trakt.tv', 'GET', /^\/(?:users\/settings|sync\/(?:watched|watchlist|ratings)\/(?:movies|shows))$/],
  ['api.trakt.tv', 'POST', /^\/sync\/(?:history|watchlist|ratings)$/],
];
function allowed(method, url, body) {
  let u;
  try { u = new URL(url); } catch { return false; }
  if (u.protocol !== 'https:' || u.username || u.password || u.port || u.hash) return false;
  if (body != null && (typeof body !== 'string' || body.length > MAX_BODY || body.includes('DeleteMediaListEntry'))) return false;
  return ROUTES.some(([host, verb, path]) => u.hostname === host && method === verb && path.test(u.pathname));
}
async function linkRequest({ url, method = 'GET', headers = {}, body = null, contentType = '' } = {}, fetchImpl, version = '') {
  const verb = String(method).toUpperCase();
  if (!allowed(verb, String(url), body)) throw new Error('link_not_allowed');
  const sent = { 'user-agent': `VANTARA/${version}` };
  for (const [name, value] of Object.entries(headers ?? {})) if (HEADERS.has(name.toLowerCase()) && typeof value === 'string' && value.length <= 4096 && !/[\x00-\x1f\x7f]/.test(value)) sent[name.toLowerCase()] = value;
  if (verb !== 'GET') sent['content-type'] = contentType === 'application/x-www-form-urlencoded' ? contentType : 'application/json';
  const reply = await fetchImpl(String(url), { method: verb, headers: sent, ...(verb === 'GET' ? {} : { body: body ?? '' }), credentials: 'omit', redirect: 'error', signal: AbortSignal.timeout(60_000) });
  const text = await reply.text();
  if (text.length > MAX_REPLY) throw new Error('link_too_large');
  return { status: reply.status, text, retryAfter: reply.headers.get('retry-after') ?? '', pages: reply.headers.get('x-pagination-page-count') ?? '' };
}
/** صفحة الموافقة ترجع إلى التطبيق بهذا الرابط، ولا يُفتح خارجه. */
const isLinkReturn = (url) => /^com\.vantara\.app(?:\.debug)?:\/\/link\/[a-z]+\?/.test(String(url));
module.exports = { allowed, linkRequest, isLinkReturn };
