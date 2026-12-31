import {describe,it,expect,vi} from 'vitest';
import {parseHTML} from 'linkedom';
import {createSourceVerification,onSourceVerified,verificationCovers,verifySourceDomains} from './source-verification.js';

function fixture(){
  const {document}=parseHTML('<html><body><main>المحتوى الأصلي</main></body></html>');
  const listeners=new Map(), removers=[];
  const plugin={
    pending:vi.fn(async()=>({pending:[]})),
    addListener:vi.fn((name,fn)=>{
      listeners.set(name,fn);
      const remove=vi.fn();removers.push(remove);
      return Promise.resolve({remove});
    }),
    begin:vi.fn(async({host})=>({host,state:'verified'})),
  };
  return {document,plugin,listeners,removers};
}

describe('explicit source verification without unsolicited overlay',()=>{
  it('never routes a private runtime challenge to the legacy shared-cookie verifier',async()=>{
    const f=fixture(),retry=vi.fn(),runtimePlugin={verify:vi.fn(async({host})=>({host,state:'verified',ok:true}))};
    const c=createSourceVerification({...f,runtimePlugin});await c.ready;
    c.require({host:'source.example',kind:'cloudstream',state:'required',retry});
    expect(f.plugin.begin).not.toHaveBeenCalled();
    expect(await c.begin('source.example')).toMatchObject({ok:true});
    expect(runtimePlugin.verify).toHaveBeenCalledWith({host:'source.example'});expect(f.plugin.begin).not.toHaveBeenCalled();expect(retry).not.toHaveBeenCalled();c.close();
  });
  it('keeps a private challenge pending when its private bridge is absent',async()=>{
    const f=fixture(),c=createSourceVerification({...f,runtimePlugin:null});await c.ready;
    c.require({host:'source.example',kind:'cloudstream',state:'required'});
    expect(await c.begin('source.example')).toMatchObject({ok:false});expect(f.plugin.begin).not.toHaveBeenCalled();expect(c.list()).toHaveLength(1);c.close();
  });
  it('keeps an expired challenge pending silently until explicit verification succeeds',async()=>{
    const f=fixture(),c=createSourceVerification(f);await c.ready;
    c.require({host:'source.example',state:'required'});
    f.listeners.get('state')({host:'source.example',state:'expired',reason:'timeout'});
    expect(c.list()).toMatchObject([{host:'source.example',state:'expired'}]);
    expect(f.document.body.textContent).toBe('المحتوى الأصلي');
    expect(f.plugin.begin).not.toHaveBeenCalled();c.close();
  });
  it('does not recreate a verification challenge when the one content retry fails',async()=>{
    const f=fixture(),c=createSourceVerification(f);await c.ready;
    c.require({host:'source.example',retry:async()=>{throw new Error('content timeout');}});
    expect(await c.begin('source.example')).toMatchObject({ok:false,verified:true});
    expect(c.list()).toEqual([]);expect(f.plugin.begin).toHaveBeenCalledTimes(1);c.close();
  });
  it('verifies only the exact source domain and retries once without opening another source',async()=>{
    const f=fixture(),retry=vi.fn(async()=>({ok:true}));
    f.plugin.pending.mockResolvedValue({pending:[{host:'other.example'},{host:'source.example'}]});
    expect(await verifySourceDomains({plugin:f.plugin,domains:['https://source.example/path'],retry})).toEqual({ok:true});
    expect(f.plugin.begin).toHaveBeenCalledWith({host:'source.example'});expect(retry).toHaveBeenCalledTimes(1);
    f.plugin.begin.mockClear();retry.mockClear();
    await verifySourceDomains({plugin:f.plugin,domains:['https://sub.source.example'],retry});
    expect(f.plugin.begin).not.toHaveBeenCalled();expect(retry).not.toHaveBeenCalled();
  });
  it('records background verification requests without altering the screen or starting a browser',async()=>{
    const f=fixture(),c=createSourceVerification(f);await c.ready;
    const changes=[],unsubscribe=c.subscribe(rows=>changes.push(rows));
    f.listeners.get('required')({host:'source.example',sourceName:'مصدر',state:'required'});
    expect(f.plugin.begin).not.toHaveBeenCalled();
    expect(f.document.body.textContent).toBe('المحتوى الأصلي');
    expect(f.document.querySelector('[data-source-verification]')).toBeNull();
    expect(c.list()).toMatchObject([{host:'source.example',sourceName:'مصدر'}]);
    expect(changes.at(-1)).toHaveLength(1);
    unsubscribe();c.close();
  });
  it('launches the WebView only from an explicit begin action and retries once',async()=>{
    const f=fixture(),retry=vi.fn(),c=createSourceVerification(f);await c.ready;
    c.require({host:'source.example',sourceName:'مصدر',retry});
    await Promise.all([c.begin('source.example'),c.begin('source.example')]);
    expect(f.plugin.begin).toHaveBeenCalledTimes(1);
    expect(retry).toHaveBeenCalledTimes(1);
    expect(c.list()).toEqual([]);
    c.close();
  });
  it('does not retry a cancelled or failed verification',async()=>{
    const f=fixture(),retry=vi.fn();
    f.plugin.begin.mockResolvedValue({host:'source.example',state:'cancelled'});
    const c=createSourceVerification(f);await c.ready;
    c.require({host:'source.example',retry});
    await c.begin('source.example');
    expect(retry).not.toHaveBeenCalled();
    expect(c.list()[0].message).toContain('أُلغي');
    c.close();
  });
  it('retains the precise native failure without retrying content or changing the screen',async()=>{
    const f=fixture(),retry=vi.fn();
    f.plugin.begin.mockResolvedValue({host:'source.example',state:'failed',reason:'unsupported_webview'});
    const c=createSourceVerification(f);await c.ready;c.require({host:'source.example',retry});
    const result=await c.begin('source.example');
    expect(result.error).toContain('إصدار Android');
    expect(c.list()[0]).toMatchObject({reason:'unsupported_webview',message:result.error});
    expect(retry).not.toHaveBeenCalled();expect(f.plugin.begin).toHaveBeenCalledOnce();
    expect(f.document.body.textContent).toBe('المحتوى الأصلي');c.close();
  });
  it('explains background renderer failure silently and retains the source for manual retry',async()=>{
    const f=fixture(),c=createSourceVerification(f);await c.ready;
    f.listeners.get('state')({host:'source.example',state:'failed',reason:'renderer_gone'});
    expect(c.list()[0].message).toContain('صفحة التحقق');
    expect(f.plugin.begin).not.toHaveBeenCalled();
    expect(f.document.body.textContent).toBe('المحتوى الأصلي');c.close();
  });
  it('never registers malformed or private hosts',async()=>{
    const f=fixture(),c=createSourceVerification(f);await c.ready;
    for(const host of ['<img onerror=x>','127.0.0.1','localhost','source.example/path','https://source.example'])c.require({host});
    expect(c.list()).toHaveLength(0);
    expect(f.document.querySelector('[data-source-verification]')).toBeNull();
    c.close();
  });
  it('removes listeners, clears observers and ignores late bridge events',async()=>{
    const f=fixture();let resolve;
    f.plugin.pending.mockReturnValue(new Promise(r=>resolve=r));
    const c=createSourceVerification(f);const changed=vi.fn();c.subscribe(changed);
    c.close();resolve({pending:[{host:'source.example'}]});await c.ready;
    expect(c.list()).toEqual([]);
    expect(changed).toHaveBeenCalledTimes(1);
    expect(f.removers.every(r=>r.mock.calls.length===1)).toBe(true);
  });
  it('isolates bridge failures without a global toast or unhandled rejection',async()=>{
    const f=fixture();f.plugin.pending.mockRejectedValue(new Error('bridge unavailable'));
    f.plugin.begin.mockRejectedValue(new Error('renderer terminated'));
    const c=createSourceVerification(f);await c.ready;
    c.require({host:'source.example'});
    await expect(c.begin('source.example')).resolves.toMatchObject({ok:false});
    expect(c.list()[0].message).toContain('تعذّر');
    expect(f.document.body.textContent).toBe('المحتوى الأصلي');
    c.close();
  });
});

it('never exposes another host verification as success to the caller',async()=>{
 const f=fixture(),retry=vi.fn();f.plugin.begin.mockResolvedValue({host:'other.example',state:'verified',ok:true});
 const c=createSourceVerification(f);await c.ready;c.require({host:'source.example',retry});
 const result=await c.begin('source.example');
 expect(result.ok).toBe(false);expect(result.state).toBe('failed');
 expect(c.list()).toMatchObject([{host:'source.example'}]);expect(retry).not.toHaveBeenCalled();c.close();
});
it('a CloudStream verification closed by the page (not the user) shows its real reason, not «cancelled»',async()=>{
 const plugin={pending:async()=>({pending:[{host:'rift.example',kind:'cloudstream'}]})};
 const reasons={unsafe_endpoint:'عنوان صفحة التحقق غير مدعوم بأمان.',network_error:'تعذّر تحميل صفحة التحقق من المصدر. حاول لاحقًا.',user_cancelled:'أُلغي التحقق. يمكنك المحاولة من جديد.'};
 for(const [reason,message] of Object.entries(reasons)){
  const runtimePlugin={verify:async({host})=>({host,state:'cancelled',reason})};
  expect(await verifySourceDomains({plugin,runtimePlugin,domains:['https://rift.example/']})).toEqual({ok:false,error:message});
 }
});

describe('CF01: نجاح التحقق = نجاح الطلب الأصلي بعده', () => {
  it('تحدٍّ جديد أثناء إعادة الطلب يبقي المصدر في «تحتاج تحقق» برسالة صادقة (لا «تم» كاذبة)', async () => {
    const f = fixture(), c = createSourceVerification(f); await c.ready;
    c.require({ host: 'source.example', retry: async () => { f.listeners.get('required')({ host: 'source.example', state: 'required' }); return { ok: false }; } });
    const out = await c.begin('source.example');
    expect(out).toMatchObject({ ok: false, reason: 'still_challenged' });
    expect(c.list()).toEqual([expect.objectContaining({ host: 'source.example', state: 'failed', reason: 'still_challenged' })]);
    c.close();
  });
  it('إعادة طلب ناجحة بلا تحدٍّ جديد: يخرج من القائمة', async () => {
    const f = fixture(), c = createSourceVerification(f); await c.ready;
    c.require({ host: 'source.example', retry: async () => ({ ok: true }) });
    expect(await c.begin('source.example')).toEqual({ ok: true });
    expect(c.list()).toEqual([]);
    c.close();
  });
  it('أثناء إعادة الطلب يبقى ظاهرًا بحالة «يتحقق» (لا يختفي قبل الإثبات)', async () => {
    const f = fixture(), c = createSourceVerification(f); await c.ready;
    let during = null;
    c.require({ host: 'source.example', retry: async () => { during = c.list(); return { ok: true }; } });
    await c.begin('source.example');
    expect(during).toEqual([expect.objectContaining({ host: 'source.example', verifying: true })]);
    c.close();
  });
});

it('keeps the pending row visible after a native verified event until the source confirms the replay', async () => {
  const f = fixture();
  const verification = createSourceVerification(f);
  await verification.ready;
  let finish;
  f.plugin.begin.mockReturnValue(new Promise(resolve => { finish = resolve; }));
  let during;
  verification.require({ host: 'source.example', state: 'required', retry: async () => {
    during = verification.list();
    return { ok: true };
  } });
  const result = verification.begin('source.example');
  f.listeners.get('state')({ host: 'source.example', state: 'verified' });
  expect(verification.list()).toMatchObject([{ host: 'source.example', verifying: true }]);
  finish({ host: 'source.example', state: 'verified' });
  expect(await result).toMatchObject({ ok: true });
  expect(during).toMatchObject([{ host: 'source.example', verifying: true }]);
  expect(verification.list()).toEqual([]);
  verification.close();
});

it('treats a replay rejection flagged by the source as an unfinished verification without needing a native event', async () => {
  const f = fixture();
  const verification = createSourceVerification(f);
  await verification.ready;
  verification.require({ host: 'source.example', state: 'required', retry: async () => {
    throw Object.assign(new Error('verification'), { code: 'VERIFICATION_REQUIRED' });
  } });
  expect(await verification.begin('source.example')).toMatchObject({ ok: false, reason: 'still_challenged' });
  expect(verification.list()).toMatchObject([{ host: 'source.example', reason: 'still_challenged' }]);
  verification.close();
});

describe('native verified result and real refusals',()=>{
  it('a native verified result without a replay is success without a fake site confirmation',async()=>{
    const f=fixture(),c=createSourceVerification(f);await c.ready;
    c.require({host:'hijala.com',state:'required'});
    const out=await c.begin('hijala.com');
    expect(out).toMatchObject({ok:true});
    expect(out.confirmed).toBeUndefined();
    expect(c.list()).toHaveLength(0);c.close();
  });
  it('a site that still challenges after the import keeps the request pending with its real reason',async()=>{
    const f=fixture();f.plugin.begin=vi.fn(async({host})=>({host,state:'failed',reason:'still_challenged'}));
    const c=createSourceVerification(f);await c.ready;
    c.require({host:'hijala.com',state:'required'});
    const out=await c.begin('hijala.com');
    expect(out.ok).toBe(false);
    expect(out.error).toMatch(/الموقع لم يقبل التحقق/);
    expect(c.list()).toMatchObject([{host:'hijala.com',state:'failed'}]);c.close();
  });
  it('every native refusal reason has its own message',async()=>{
    const {verificationMessage}=await import('./source-verification.js');
    for(const reason of ['unconfirmed','no_clearance','no_session_cookie','cookie_scope_mismatch','still_challenged'])
      expect(verificationMessage({reason})).not.toBe('لم يكتمل التحقق. يمكنك المحاولة من جديد.');
  });
});

describe('one check serves every screen waiting on the site',()=>{
  const listen=()=>{const seen=[];return {seen,stop:onSourceVerified(event=>seen.push(event))};};
  it('one page is opened for parallel requests, and every waiting screen hears it once passed',async()=>{
    const f=fixture(),c=createSourceVerification(f);await c.ready;
    const a=listen(),b=listen();
    c.require({host:'www.site.example',state:'required'});
    const [first,second]=await Promise.all([c.begin('www.site.example'),c.begin('www.site.example')]);
    expect(first).toMatchObject({ok:true});expect(second).toMatchObject({ok:true});
    expect(f.plugin.begin).toHaveBeenCalledTimes(1);
    for(const {seen,stop} of [a,b]){expect(seen).toHaveLength(1);stop();}
    const [event]=a.seen;
    expect(verificationCovers(event,{sourceId:'x',hosts:['api.site.example']})).toBe(true);
    expect(verificationCovers(event,{sourceId:'x',hosts:['other.example']})).toBe(false);
    c.close();
  });
  it('a cancelled check announces nothing and opens nothing again by itself',async()=>{
    const f=fixture();f.plugin.begin.mockResolvedValue({host:'site.example',state:'cancelled',reason:'user_cancelled'});
    const c=createSourceVerification(f);await c.ready;const {seen,stop}=listen();
    c.require({host:'site.example',state:'required'});
    expect(await c.begin('site.example')).toMatchObject({ok:false});
    await new Promise(r=>setTimeout(r,20));
    expect(seen).toEqual([]);expect(f.plugin.begin).toHaveBeenCalledTimes(1);expect(c.list()).toHaveLength(1);
    stop();c.close();
  });
  it('two CloudStream sources on one site keep their own request, and one check never speaks for the other',async()=>{
    const f=fixture(),runtimePlugin={verify:vi.fn(async({host})=>({host,state:'verified',ok:true}))};
    let rows=['cs-a','cs-b'].map(sourceId=>({host:'site.example',kind:'cloudstream',sourceId,sourceName:sourceId,state:'required',token:sourceId}));
    f.plugin.pending.mockImplementation(async()=>({pending:rows}));
    const c=createSourceVerification({...f,runtimePlugin});await c.ready;const {seen,stop}=listen();
    expect(c.list().map(x=>x.sourceId)).toEqual(['cs-a','cs-b']);
    expect(await c.beginSource({host:'site.example',sourceId:'cs-b'})).toMatchObject({ok:true});
    expect(runtimePlugin.verify).toHaveBeenCalledWith({host:'site.example',sourceId:'cs-b'});
    expect(c.list().map(x=>x.sourceId)).toEqual(['cs-a']);
    expect(verificationCovers(seen[0],{sourceId:'cs-a',hosts:['site.example']})).toBe(false);
    expect(verificationCovers(seen[0],{sourceId:'cs-b'})).toBe(true);
    stop();c.close();
  });
  it('a source refused by another host than its own site is still found by its id',async()=>{
    const f=fixture();f.plugin.pending.mockResolvedValue({pending:[{host:'moved.example',sourceId:'s1'}]});
    expect(await verifySourceDomains({plugin:f.plugin,domains:['https://site.example'],sourceId:'s1'})).toEqual({ok:true});
    expect(f.plugin.begin).toHaveBeenCalledWith({host:'moved.example'});
  });
});
it('a site blocked on this network reaches the caller by name, with its own message',async()=>{
  const f=fixture();
  f.plugin.pending.mockResolvedValue({pending:[{host:'site.example',sourceId:'s1'}]});
  f.plugin.begin.mockResolvedValue({host:'site.example',state:'failed',reason:'network_blocked'});
  const out=await verifySourceDomains({plugin:f.plugin,sourceId:'s1'});
  expect(out).toMatchObject({ok:false,reason:'network_blocked'});
  expect(out.error).toMatch(/محجوب على شبكتك/);
});
