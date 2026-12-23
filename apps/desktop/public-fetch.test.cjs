const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { fetchPublicBytes } = require('./public-fetch.cjs');

/** net.request كما في Electron: قفزة لا يتبعها أحد في حدثها نفسه تُلغى بخطأ «Redirect was cancelled». */
function fakeNet(routes) {
  const requested = [];
  return { requested, request({ url, redirect }) {
    assert.equal(redirect, 'manual');
    requested.push(url);
    const req = new EventEmitter();
    req.abort = () => { req.aborted = true; };
    req.end = () => setImmediate(() => {
      const route = routes[url] ?? { status: 404 };
      if (route.to) { req.emit('redirect', 302, 'GET', route.to, {}); return req.emit('error', new Error('Redirect was cancelled')); }
      if (route.hang) return;
      const res = new EventEmitter();
      res.statusCode = route.status ?? 200; res.headers = route.headers ?? {};
      req.emit('response', res);
      for (const part of route.parts ?? []) res.emit('data', Buffer.from(part));
      if (route.cut) return res.emit('aborted');
      res.emit('end');
    });
    return req;
  } };
}
const everyone = async () => ({ endpoints: [{ address: '140.82.121.4', family: 'ipv4' }] });
const get = (net, url, limit = 100, resolve = everyone, timeoutMs) => fetchPublicBytes(url, limit, { net, resolve, ...(timeoutMs ? { timeoutMs } : {}) });

test('ملف خلف تحويلات GitHub يصل كاملًا', async () => {
  const net = fakeNet({
    'https://github.com/a/repo.json': { to: 'https://raw.githubusercontent.com/a/repo.json' },
    'https://raw.githubusercontent.com/a/repo.json': { to: '/b/repo.json' },
    'https://raw.githubusercontent.com/b/repo.json': { parts: ['{"a"', ':1}'] },
  });
  assert.equal((await get(net, 'https://github.com/a/repo.json')).toString(), '{"a":1}');
  assert.equal(net.requested.length, 3);
});
test('قفزة وسيطة إلى الشبكة المحلية تُرفض قبل أن يخرج طلبها', async () => {
  for (const inside of ['https://192.168.1.1/admin', 'http://example.com/', 'https://[ff02::1]/', 'https://localhost/']) {
    const net = fakeNet({ 'https://repo.example.com/': { to: inside }, [inside]: { to: 'https://repo.example.com/ok' } });
    await assert.rejects(get(net, 'https://repo.example.com/'));
    assert.deepEqual(net.requested, ['https://repo.example.com/']);
  }
});
test('اسم عام يُحل إلى عنوان محلي يُرفض بلا أي طلب', async () => {
  const net = fakeNet({});
  await assert.rejects(get(net, 'https://rebind.example.com/', 100, async () => ({ endpoints: [{ address: '1.1.1.1' }, { address: '10.0.0.5' }] })), /الشبكة المحلية/);
  assert.deepEqual(net.requested, []);
});
test('خلف وكيل لا يحل الأسماء محليًا، أو VPN بوضع Fake-IP: التنزيل يعمل', async () => {
  const net = fakeNet({ 'https://repo.example.com/': { parts: ['ok'] } });
  assert.equal(String(await get(net, 'https://repo.example.com/', 100, async () => { throw new Error('ERR_NAME_NOT_RESOLVED'); })), 'ok');
  assert.equal(String(await get(net, 'https://repo.example.com/', 100, async () => ({ endpoints: [{ address: '198.18.0.12' }] }))), 'ok');
  await assert.rejects(get(net, 'https://198.18.0.12/'));
});
test('الحد والانقطاع والتوقف وحلقة التحويل أخطاء، لا ملف ناقص ولا انتظار بلا نهاية', async () => {
  await assert.rejects(get(fakeNet({ 'https://a.example.com/': { parts: ['12345', '67890'] } }), 'https://a.example.com/', 8), /الحد/);
  await assert.rejects(get(fakeNet({ 'https://a.example.com/': { headers: { 'content-length': '900' } } }), 'https://a.example.com/', 8), /الحد/);
  await assert.rejects(get(fakeNet({ 'https://a.example.com/': { parts: ['12'], cut: true } }), 'https://a.example.com/'), /انقطع/);
  await assert.rejects(get(fakeNet({ 'https://a.example.com/': { hang: true } }), 'https://a.example.com/', 8, everyone, 20), /توقف/);
  await assert.rejects(get(fakeNet({ 'https://a.example.com/': { to: 'https://a.example.com/' } }), 'https://a.example.com/'), /تحويلات/);
  await assert.rejects(get(fakeNet({}), 'https://a.example.com/'), /404/);
});
