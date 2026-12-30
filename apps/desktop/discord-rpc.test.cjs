const { test } = require('node:test'); const assert = require('node:assert/strict'); const net = require('node:net'); const os = require('node:os'); const path = require('node:path'); const fs = require('node:fs');
const { buildActivity, createDiscordRpc, encode, pipePaths } = require('./discord-rpc.cjs');
const ID = '123456789012345678';
const wait = async (ok, ms = 3000) => { const end = Date.now() + ms; while (!ok()) { if (Date.now() > end) throw new Error('timeout'); await new Promise((r) => setTimeout(r, 5)); } };
/** تطبيق Discord مزيّف على مقبس محلي حقيقي: يقرأ الإطارات كما في الوثيقة، ويرد READY. */
function discord(file) {
  const got = []; const live = new Set();
  const server = net.createServer((s) => {
    live.add(s); s.on('close', () => live.delete(s)); s.on('error', () => {});
    let b = Buffer.alloc(0);
    s.on('data', (c) => { b = Buffer.concat([b, c]); while (b.length >= 8 && b.length >= 8 + b.readInt32LE(4)) { const op = b.readInt32LE(0), n = b.readInt32LE(4); const m = JSON.parse(b.subarray(8, 8 + n)); b = b.subarray(8 + n); got.push([op, m]); if (op === 0) s.write(encode(1, { cmd: 'DISPATCH', evt: 'READY', data: {} })); } });
  });
  return { got, live, activities: () => got.filter(([op, m]) => op === 1 && m.cmd === 'SET_ACTIVITY').map(([, m]) => m.args.activity), start: () => new Promise((r) => server.listen(file, r)), stop: () => new Promise((r) => { for (const s of live) s.destroy(); server.close(r); }) };
}
const folder = () => fs.mkdtempSync(path.join(os.tmpdir(), 'rpc-'));
const paths = (dir) => [0, 1, 2].map((i) => (process.platform === 'win32' ? `\\\\?\\pipe\\vantara-test-${path.basename(dir)}-${i}` : path.join(dir, `discord-ipc-${i}`)));

test('المسار على ويندوز هو قناة Discord الموثّقة', () => {
  assert.equal(pipePaths('win32')[0], '\\\\?\\pipe\\discord-ipc-0'); assert.equal(pipePaths('win32').length, 10);
  assert.equal(pipePaths('linux', { XDG_RUNTIME_DIR: '/run/u' })[1], '/run/u/discord-ipc-1');
});
test('لا يعبر إلا المعروف: لا أزرار ولا أسرار ولا صورة برابط خاص، والنص بحدوده', () => {
  const a = buildActivity({ details: 'رماد', state: 'الفصل 3', image: 'https://s4.anilist.co/x.jpg', watching: true, startedAt: 5, buttons: [{ url: 'x' }], secrets: { join: 'x' }, party: {} });
  assert.deepEqual(a, { type: 3, details: 'رماد', state: 'الفصل 3', timestamps: { start: 5 }, assets: { large_image: 'https://s4.anilist.co/x.jpg' }, instance: false });
  for (const image of ['http://a/b.jpg', 'https://a/b.jpg?token=1', 'file:///c', 'https://u:p@a/b']) assert.equal(buildActivity({ details: 'رماد', image }).assets, undefined);
  assert.equal([...buildActivity({ details: 'م'.repeat(400) }).details].length, 128);
  assert.equal(buildActivity({ details: ' ' }), null); assert.equal(buildActivity('x'), null);
});
test('مصافحة ثم نشاط، والمتلاحق يُجمع في الأخير، والإخفاء فوري ويُغلق القناة', async () => {
  const dir = folder(); const p = paths(dir); const d = discord(p[1]); await d.start();
  const rpc = createDiscordRpc({ paths: p, pid: 42, gapMs: 150 });
  try {
    rpc.set(ID, { details: 'رماد', state: 'الفصل 1' });
    await wait(() => d.activities().length === 1);
    assert.deepEqual(d.got[0], [0, { v: 1, client_id: ID }]); assert.equal(d.got[1][1].args.pid, 42);
    for (const n of [2, 3, 4]) rpc.set(ID, { details: 'رماد', state: `الفصل ${n}` });
    await wait(() => d.activities().length === 2);
    assert.equal(d.activities()[1].state, 'الفصل 4');
    rpc.set(ID, { details: 'رماد', state: 'الفصل 5' }); rpc.set(ID, null);
    await wait(() => d.activities().length === 3); assert.equal(d.activities()[2], null);
    await wait(() => d.live.size === 0);
  } finally { rpc.close(); await d.stop(); }
});
test('Discord مغلق ثم فُتح، ثم أُغلق ورجع: النشاط يصل كل مرة بلا خطأ، وبعد الإطفاء لا محاولة', async () => {
  const dir = folder(); const p = paths(dir); let tries = 0;
  const rpc = createDiscordRpc({ paths: p, retryMs: 40, gapMs: 0, connect: (x) => { tries += 1; return net.connect(x); } });
  try {
    rpc.set(ID, { details: 'مدى' }); await wait(() => tries >= 4);
    let d = discord(p[0]); await d.start(); await wait(() => d.activities().length === 1); await d.stop();
    d = discord(p[0]); await d.start(); await wait(() => d.activities().length === 1);
    rpc.set(ID, null); await wait(() => d.live.size === 0); await d.stop();
    const before = tries; await new Promise((r) => setTimeout(r, 160)); assert.equal(tries, before);
    assert.deepEqual(rpc.set('ليس رقمًا', { details: 'مدى' }), { connected: false }); await new Promise((r) => setTimeout(r, 60)); assert.equal(tries, before);
  } finally { rpc.close(); }
});
