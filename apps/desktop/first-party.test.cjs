const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {firstPartyRequest,cloudflareApiRequest,serverOrigin}=require('./first-party.cjs');
test('نقل الحسابات يصل للخادم الأصلي وحده ولا يمرر هوية الحساب إلى إضافات خارجية',async()=>{
  let called;
  const out=await firstPartyRequest({url:'https://vantara-sync.ngm-309.workers.dev/v1/accounts',method:'GET',headers:{authorization:'Bearer private-session'}},async(url,options)=>{called={url,options};return new Response('{"accounts":[]}',{status:200,headers:{'content-type':'application/json'}});});
  assert.equal(out.status,200);assert.equal(out.text,'{"accounts":[]}');
  assert.equal(called.options.headers.authorization,'Bearer private-session');
  for(const url of ['https://torrentio.strem.fun/v1/accounts','http://vantara-sync.ngm-309.workers.dev/v1/accounts','https://vantara-sync.ngm-309.workers.dev.example/v1/accounts'])
    await assert.rejects(firstPartyRequest({url},async()=>{throw Error('طلب خارجي غير متوقع');}));
});
test('صورة الحساب الثنائية تصل دون تحويل بايتاتها إلى نص',async()=>{
  const bytes=Buffer.from([0,255,137,80,78,71]);let sent;
  await firstPartyRequest({url:'https://vantara-sync.ngm-309.workers.dev/v1/media',method:'POST',headers:{'content-type':'image/png'},bodyBase64:bytes.toString('base64')},async(_url,options)=>{sent=options.body;return new Response('{}');});
  assert.deepEqual(sent,bytes);
});
test('خادم بديل ضبطه المستخدم يُقبل وحده بجانب الأصلي، وHTTP خارجي لا',async()=>{
  assert.equal(serverOrigin('https://my-sync.example.workers.dev/'),'https://my-sync.example.workers.dev');
  assert.equal(serverOrigin('http://127.0.0.1:8787'),'http://127.0.0.1:8787');
  for(const bad of ['http://evil.example','https://u:p@x.example','javascript:alert(1)',''])assert.equal(serverOrigin(bad),null,bad);
  const origins=['https://vantara-sync.ngm-309.workers.dev','https://my-sync.example.workers.dev'];
  const ok=await firstPartyRequest({url:'https://my-sync.example.workers.dev/v1/sync'},async()=>new Response('{}'),origins);
  assert.equal(ok.status,200);
  const healthOk=await firstPartyRequest({url:'https://my-sync.example.workers.dev/health'},async()=>new Response('{"ok":true}'),origins);
  assert.equal(healthOk.status,200);
  await assert.rejects(firstPartyRequest({url:'https://other.example/v1/sync'},async()=>new Response('{}'),origins));
});
test('جسر Cloudflare يبني multipart صريحًا ومستورد في main.cjs',async()=>{
  let sent;
  const res=await cloudflareApiRequest({
    path:'/accounts/acc1/workers/scripts/vantara-test',
    method:'PUT',
    token:'cf_test_token_1234567890',
    multipart:[
      {name:'metadata',contentType:'application/json',value:'{"main_module":"worker.mjs"}'},
      {name:'worker.mjs',filename:'worker.mjs',contentType:'application/javascript+module',value:'export default {}'},
    ],
  },async(url,options)=>{sent={url,options};return new Response('{"success":true,"result":{}}',{status:200});});
  assert.equal(res.ok,true);
  assert.equal(sent.url,'https://api.cloudflare.com/client/v4/accounts/acc1/workers/scripts/vantara-test');
  assert.match(sent.options.headers['content-type'],/^multipart\/form-data; boundary=/);
  assert.ok(Buffer.isBuffer(sent.options.body));
  const text=sent.options.body.toString('utf8');
  assert.ok(text.includes('Content-Type: application/json'));
  assert.ok(text.includes('Content-Type: application/javascript+module'));
  const mainSrc=fs.readFileSync(path.join(__dirname,'main.cjs'),'utf8');
  assert.match(mainSrc,/cloudflareApiRequest\s*,/);
});
