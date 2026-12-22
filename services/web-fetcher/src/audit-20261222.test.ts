/** تدقيق 22 ديسمبر 2026: ما ثبت على جالب الويب. كل حالة تفشل على الكود قبل إصلاحها. */
import { mintIdentityToken } from '@vantara/domain';
import { describe, expect, it, vi } from 'vitest';
import { mintGrant } from './grant.ts';
import { createHandler, type Env } from './index.ts';

const SECRET = 'fetcher-test-identity-secret-32-chars!!';
const env: Env = { VANTARA_IDENTITY_SECRET: SECRET, ALLOWED_ORIGINS: 'https://vantara-bcf.pages.dev' };
const auth = async () => `Bearer ${await mintIdentityToken({ userId: 'audit', deviceId: 'd1' }, SECRET)}`;
type Route = (init: RequestInit) => Response | Promise<Response>;
function upstreamOf(routes: Record<string, Route>) {
  const seen: Array<{ url: string; headers: Headers }> = [];
  const impl = (async (input: RequestInfo | URL, init: RequestInit = {}) => {
    seen.push({ url: String(input), headers: new Headers(init.headers) });
    return routes[String(input)]?.(init) ?? new Response('nope', { status: 404 });
  }) as typeof fetch;
  return { impl, seen };
}
const ask = async (impl: typeof fetch, body: string, e: Env = env) =>
  createHandler(impl)(new Request('https://vantara-fetch.example/v1/fetch', { method: 'POST', headers: { 'content-type': 'application/json', authorization: await auth() }, body }), e);
const media = async (impl: typeof fetch, u: string) =>
  createHandler(impl)(new Request(`https://vantara-fetch.example/v1/media?u=${encodeURIComponent(u)}&g=${(await mintGrant('audit', SECRET)).grant}`), env);
const SITE = 'https://3asq.online/';

describe('جالب الويب', () => {
  it('جسم null أو ترويسة لا تصلح: 400 لا عطل', async () => {
    const { impl } = upstreamOf({ [SITE]: () => new Response('ok') });
    expect((await ask(impl, 'null')).status).toBe(400);
    const bad = await ask(impl, JSON.stringify({ url: SITE, headers: { accept: 'a\nb' } }));
    expect(bad.status).toBe(400);
    expect(await bad.json()).toMatchObject({ error: 'bad_header' });
  });

  it('طلب أكبر من الحد يُرفض 413 ولا يصل الموقع', async () => {
    const { impl, seen } = upstreamOf({ [SITE]: () => new Response('ok') });
    expect((await ask(impl, JSON.stringify({ url: SITE, junk: 'x'.repeat(300 * 1024) }))).status).toBe(413);
    expect(seen).toHaveLength(0);
  });

  it('رمز CSRF يبقى مع موقعه ولا يخرج مع تحويل إلى موقع آخر', async () => {
    const { impl, seen } = upstreamOf({
      'https://uqload.is/e/1': () => new Response(null, { status: 302, headers: { location: 'https://uqload.vc/e/1' } }),
      'https://uqload.vc/e/1': () => new Response('ok'),
    });
    expect((await ask(impl, JSON.stringify({ url: 'https://uqload.is/e/1', headers: { 'x-csrf-token': 'secret' } }))).status).toBe(200);
    expect(seen.map((s) => s.headers.get('x-csrf-token'))).toEqual(['secret', null]);
  });

  it('صفحة موقع آخر تُسلَّم معزولة عن نطاق الجالب', async () => {
    const { impl } = upstreamOf({ [SITE]: () => new Response('<script>1</script>', { headers: { 'content-type': 'text/html' } }) });
    const res = await ask(impl, JSON.stringify({ url: SITE }));
    expect(res.headers.get('content-security-policy')).toBe('sandbox');
    expect(res.headers.get('x-content-type-options')).toBe('nosniff');
  });

  it('التحويلات البطيئة لها ميزانية واحدة، لا مهلة كاملة لكل قفزة', async () => {
    const limits: number[] = [];
    const timeout = vi.spyOn(AbortSignal, 'timeout').mockImplementation((ms) => { limits.push(ms); return new AbortController().signal; });
    let clock = 1_000_000_000_000;
    const now = vi.spyOn(Date, 'now').mockImplementation(() => clock);
    try {
      const token = await auth();
      const hop = (n: number): Route => () => { clock += 20_000; return n < 3 ? new Response(null, { status: 302, headers: { location: `${SITE}${n + 1}` } }) : new Response('ok'); };
      const { impl } = upstreamOf({ [`${SITE}0`]: hop(0), [`${SITE}1`]: hop(1), [`${SITE}2`]: hop(2), [`${SITE}3`]: hop(3) });
      await createHandler(impl)(new Request('https://vantara-fetch.example/v1/fetch', { method: 'POST', headers: { authorization: token }, body: JSON.stringify({ url: `${SITE}0` }) }), env);
      expect(limits.slice(0, 3)).toEqual([25_000, 25_000, 5_000]);
    } finally { timeout.mockRestore(); now.mockRestore(); }
  });

  it('صفحة تحدٍّ بلا نهاية تُقطع بدل أن تملأ الذاكرة', async () => {
    let sent = 0;
    const { impl } = upstreamOf({ [SITE]: () => new Response(new ReadableStream({ pull(c) { sent += 1; if (sent > 64) c.close(); else c.enqueue(new Uint8Array(256 * 1024).fill(97)); } }), { status: 403, headers: { 'content-type': 'text/html' } }) });
    const res = await ask(impl, JSON.stringify({ url: SITE }));
    expect(res.status).toBe(502);
    expect(sent).toBeLessThan(20);
  });

  it('قائمة تشغيل ليست قائمة تُرفض، والقائمة المعاد كتابتها لا تحمل وصف الأصل', async () => {
    const hls = { 'content-type': 'application/vnd.apple.mpegurl', etag: '"a"', 'last-modified': 'Mon, 01 Jan 2024 00:00:00 GMT', 'accept-ranges': 'bytes' };
    const { impl } = upstreamOf({
      'https://cdn.example/bad.m3u8': () => new Response('<html>blocked</html>', { headers: hls }),
      'https://cdn.example/good.m3u8': () => new Response('#EXTM3U\n#EXTINF:4,\na.ts\n', { headers: hls }),
    });
    expect((await media(impl, 'https://cdn.example/bad.m3u8')).status).toBe(415);
    const good = await media(impl, 'https://cdn.example/good.m3u8');
    expect(good.status).toBe(200);
    for (const name of ['etag', 'last-modified', 'accept-ranges', 'content-range']) expect(good.headers.get(name)).toBeNull();
  });
});
