const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const { allowed, linkRequest, isLinkReturn } = require('./link-api.cjs');

test('مضيفات الخدمات وحدها، ولا إزالة', () => {
  for (const [m, u] of [['POST', 'https://graphql.anilist.co'], ['PUT', 'https://api.myanimelist.net/v2/anime/1/my_list_status'], ['GET', 'https://api.trakt.tv/sync/ratings/movies?page=1&limit=250'], ['POST', 'https://auth.trakt.tv/oauth/device/token']]) assert.equal(allowed(m, u, null), true, u);
  for (const [m, u, b] of [['DELETE', 'https://api.myanimelist.net/v2/anime/1/my_list_status'], ['POST', 'https://api.trakt.tv/sync/history/remove'], ['GET', 'https://evil.test/users/settings'], ['GET', 'http://api.trakt.tv/users/settings'], ['POST', 'https://graphql.anilist.co', 'mutation{DeleteMediaListEntry(id:1){deleted}}']]) assert.equal(allowed(m, u, b), false, u);
});
test('ترويسات معروفة وحدها، والرد حقوله الأربعة', async () => {
  let seen;
  const reply = await linkRequest({ url: 'https://api.trakt.tv/users/settings', headers: { Authorization: 'Bearer x', Cookie: 'a=1' } }, async (url, init) => { seen = init; return new Response('{}', { status: 200, headers: { 'x-pagination-page-count': '3', 'set-cookie': 'z=1' } }); }, '1.2.3');
  assert.deepEqual(seen.headers, { 'user-agent': 'VANTARA/1.2.3', authorization: 'Bearer x' });
  assert.equal(seen.body, undefined);
  assert.deepEqual(reply, { status: 200, text: '{}', retryAfter: '', pages: '3' });
  await assert.rejects(linkRequest({ url: 'https://evil.test' }, async () => assert.fail('طلب خرج')), /not_allowed/);
});
test('الرجوع من صفحة الموافقة يصل التطبيق ولا يُفتح رابطًا', () => {
  assert.deepEqual(['com.vantara.app://link/mal?code=1', 'com.vantara.app.debug://link/mal?code=1', 'https://x/link/mal?code=1', 'com.vantara.app://other'].map(isLinkReturn), [true, true, false, false]);
  const main = readFileSync(path.join(__dirname, 'main.cjs'), 'utf8');
  assert.match(main, /isLinkReturn\(target\)/); assert.match(main, /register\('request-linked'/);
  assert.match(readFileSync(path.join(__dirname, 'preload.cjs'), 'utf8'), /requestLinked: call\('request-linked'\)/);
});
