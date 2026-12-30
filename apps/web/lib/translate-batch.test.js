import { describe, expect, it, vi } from 'vitest';
import { createTextBatcher } from './translate-batch.js';

const page = (i, { regionCount = 1, source = `Page ${i}`, speed } = {}) => ({
  pageHash: `h${i}`,
  seriesRef:'work',
  chapterKey:'work#1',
  pageIndex:i,
  ...(speed ? { speed } : {}),
  regions:Array.from({length:regionCount},(_,r)=>({id:`r${r}`,source,kind:'speech'})),
  image:{data:'AAAA'},
});

const batchReply = body => ({
  status:200,
  body:{
    pages:body.pages.map(p=>({
      pageHash:p.pageHash,
      pageIndex:p.pageIndex,
      status:200,
      body:{regions:p.regions,perf:{providerNetworkMs:10,batchWaitMs:2}},
    })),
  },
});

describe('adaptive background Luna assembly',()=> {
  it('collects background pages, resolves by hash even in reversed response order',async()=> {
    vi.useFakeTimers();const calls=[];
    const batch=createTextBatcher(async(path,body)=> {
      calls.push({path,body});
      return {status:200,body:{pages:body.pages.toReversed().map(p=>({pageHash:p.pageHash,pageIndex:p.pageIndex,status:200,body:{regions:[{id:'r0',arabic:p.pageHash}]}}))}};
    },{waitMs:40});
    const a=batch.enqueueTextPage(page(0)),b=batch.enqueueTextPage(page(1));
    expect(calls).toHaveLength(0);await vi.advanceTimersByTimeAsync(40);
    expect((await a).body.regions[0].arabic).toBe('h0');expect((await b).body.regions[0].arabic).toBe('h1');expect(calls).toHaveLength(1);
    vi.useRealTimers();
  });

  it('visible pages bypass assembly and expose zero batch wait telemetry',async()=> {
    const calls=[];const batch=createTextBatcher(async(path,body)=> {
      calls.push(path);
      return {status:200,body:{regions:body.regions,perf:{providerNetworkMs:0,batchWaitMs:0}}};
    });
    const visible=await batch.enqueueTextPage(page(0),{interactive:true});
    expect(calls).toEqual(['/v1/translate/text']);
    expect(visible.lunaPerf).toMatchObject({batchWaitMs:0,pagesPerBatch:1,regionsPerBatch:1});

    const controller=new AbortController();const promise=batch.enqueueTextPage(page(1),{signal:controller.signal});controller.abort();
    await expect(promise).rejects.toMatchObject({name:'AbortError'});expect(calls).toHaveLength(1);
  });

  it('coalesces semantically equivalent default and smart quality metadata',async()=> {
    vi.useFakeTimers();const calls=[];
    const batch=createTextBatcher(async(path,body)=>{calls.push({path,body});return batchReply(body);},{waitMs:40,limits:{maxPages:2}});
    const a=batch.enqueueTextPage(page(0));
    const b=batch.enqueueTextPage({...page(1),speed:'smart',sourceLang:'auto'});
    await Promise.resolve();await Promise.resolve();
    expect(calls).toHaveLength(1);
    expect(calls[0].body.pages).toHaveLength(2);
    await Promise.all([a,b]);vi.useRealTimers();
  });

  it('does not mix works or modes, and only falls back when the batch endpoint is missing',async()=> {
    vi.useFakeTimers();

    // Different semantic modes are separate groups. Each singleton goes through
    // the direct endpoint after the bounded assembly window; they are never
    // forced into a fake one-page batch.
    const separateCalls=[];
    const separate=createTextBatcher(async(path,body)=> {
      separateCalls.push({path,body});
      return {status:200,body:{pageHash:body.pageHash,perf:{providerNetworkMs:0,batchWaitMs:0}}};
    },{waitMs:40});
    const quality=separate.enqueueTextPage(page(0));
    const fast=separate.enqueueTextPage(page(1,{speed:'fast'}));
    await vi.advanceTimersByTimeAsync(40);
    expect((await quality).status).toBe(200);
    expect((await fast).status).toBe(200);
    expect(separateCalls.filter(c=>c.path.endsWith('/text'))).toHaveLength(2);
    expect(separateCalls.filter(c=>c.path.endsWith('text-batch'))).toHaveLength(0);

    // A real compatible multi-page batch may fall back to direct requests only
    // when the endpoint itself is unavailable.
    const fallbackCalls=[];
    const fallback=createTextBatcher(async(path,body)=> {
      fallbackCalls.push({path,body});
      return path.endsWith('text-batch')
        ? {status:404,body:{error:'missing'}}
        : {status:200,body:{pageHash:body.pageHash,perf:{providerNetworkMs:0,batchWaitMs:0}}};
    },{waitMs:40,limits:{maxPages:2}});
    const fa=fallback.enqueueTextPage(page(2));
    const fb=fallback.enqueueTextPage(page(3));
    await Promise.resolve();await Promise.resolve();
    expect((await fa).status).toBe(200);
    expect((await fb).status).toBe(200);
    expect(fallbackCalls.filter(c=>c.path.endsWith('text-batch'))).toHaveLength(1);
    expect(fallbackCalls.filter(c=>c.path.endsWith('/text'))).toHaveLength(2);

    // Provider/admission failures are returned as-is; retrying them here could
    // duplicate paid work.
    const failedCalls=[];
    const failed=createTextBatcher(async(path,body)=>{
      failedCalls.push({path,body});
      return {status:429,body:{error:'busy'}};
    },{waitMs:40,limits:{maxPages:2}});
    const ba=failed.enqueueTextPage(page(4));
    const bb=failed.enqueueTextPage(page(5));
    await Promise.resolve();await Promise.resolve();
    expect((await ba).status).toBe(429);
    expect((await bb).status).toBe(429);
    expect(failedCalls).toHaveLength(1);
    expect(failedCalls[0].path).toMatch(/text-batch$/);

    vi.useRealTimers();
  });

  it('sends immediately when the first adaptive limit is reached',async()=> {
    const cases=[
      {name:'pages',limits:{maxPages:2,maxRegions:99,maxSourceChars:9999,maxSourceTokens:9999},pages:[page(0),page(1)]},
      {name:'regions',limits:{maxPages:6,maxRegions:4,maxSourceChars:9999,maxSourceTokens:9999},pages:[page(0,{regionCount:2}),page(1,{regionCount:2})]},
      {name:'chars',limits:{maxPages:6,maxRegions:99,maxSourceChars:10,maxSourceTokens:9999},pages:[page(0,{source:'12345'}),page(1,{source:'67890'})]},
      {name:'tokens',limits:{maxPages:6,maxRegions:99,maxSourceChars:9999,maxSourceTokens:4},pages:[page(0,{source:'12345678'}),page(1,{source:'ABCDEFGH'})]},
    ];
    for(const test of cases){
      const calls=[];
      const batch=createTextBatcher(async(path,body)=>{calls.push({path,body});return batchReply(body);},{waitMs:1000,limits:test.limits});
      const work=test.pages.map(p=>batch.enqueueTextPage(p));
      await Promise.resolve();await Promise.resolve();
      expect(calls,test.name).toHaveLength(1);
      expect(calls[0].body.pages,test.name).toHaveLength(2);
      await Promise.all(work);
    }
  });

  it('hard-caps ahead assembly at 40ms even if an outer scheduler passes legacy 200ms',async()=> {
    vi.useFakeTimers();const calls=[];
    const batch=createTextBatcher(async(path,body)=>{
      calls.push({path,body});
      return {status:200,body:{regions:body.regions ?? [],perf:{providerNetworkMs:0,batchWaitMs:0}}};
    },{waitMs:200});
    const work=batch.enqueueTextPage(page(0));
    await vi.advanceTimersByTimeAsync(39);expect(calls).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(1);expect(calls).toHaveLength(1);
    expect(calls[0].path).toBe('/v1/translate/text');
    await work;vi.useRealTimers();
  });

  it('never extends the oldest page batch deadline when newer pages arrive',async()=> {
    vi.useFakeTimers();const calls=[];
    const batch=createTextBatcher(async(path,body)=>{calls.push({path,body});return batchReply(body);},{waitMs:40});
    const a=batch.enqueueTextPage(page(0));
    await vi.advanceTimersByTimeAsync(30);
    const b=batch.enqueueTextPage(page(1));
    await vi.advanceTimersByTimeAsync(10);
    expect(calls).toHaveLength(1);
    expect(calls[0].body.pages.map(p=>p.pageIndex)).toEqual([0,1]);
    await Promise.all([a,b]);vi.useRealTimers();
  });

  it('packs six light pages per request and bounds active batches',async()=> {
    const pending=[];const calls=[];
    const batch=createTextBatcher((path,body)=>new Promise(resolve=>{
      calls.push({path,body});
      pending.push(()=>resolve(batchReply(body)));
    }),{limits:{maxPages:6,maxRegions:48,maxSourceChars:7000,maxSourceTokens:2600}});
    const work=Array.from({length:12},(_,i)=>batch.enqueueTextPage(page(i)));
    await Promise.resolve();await Promise.resolve();
    expect(calls).toHaveLength(2);
    expect(calls.every(c=>c.body.pages.length===6)).toBe(true);
    pending.splice(0).forEach(f=>f());await Promise.all(work);
  });

  it('benchmark: batching may reduce requests only when simulated chapter wall does not rise',async()=> {
    vi.useFakeTimers();
    const makeProvider=()=>{
      let active=0,maxActive=0,calls=0;
      const queued=[];
      const pump=()=>{
        while(active<2 && queued.length){
          const job=queued.shift();active++;maxActive=Math.max(maxActive,active);
          setTimeout(()=>{
            active--;
            const result=job.path.endsWith('text-batch')
              ? batchReply(job.body)
              : {status:200,body:{regions:job.body.regions,perf:{providerNetworkMs:100,batchWaitMs:0}}};
            job.resolve(result);pump();
          },100);
        }
      };
      return {
        request:(path,body)=>new Promise(resolve=>{calls++;queued.push({path,body,resolve});pump();}),
        stats:()=>({calls,maxActive}),
      };
    };

    const pages=Array.from({length:12},(_,i)=>page(i));

    const direct=makeProvider();
    const directStart=Date.now();
    const directWork=pages.map(p=>direct.request('/v1/translate/text',p));
    await vi.runAllTimersAsync();await Promise.all(directWork);
    const directWall=Date.now()-directStart;

    const batched=makeProvider();
    const scheduler=createTextBatcher(batched.request,{
      waitMs:40,maxInFlight:2,
      limits:{maxPages:6,maxRegions:48,maxSourceChars:7000,maxSourceTokens:2600},
    });
    const batchStart=Date.now();
    const batchWork=pages.map(p=>scheduler.enqueueTextPage(p));
    await vi.runAllTimersAsync();await Promise.all(batchWork);
    const batchWall=Date.now()-batchStart;

    expect(direct.stats()).toMatchObject({calls:12,maxActive:2});
    expect(batched.stats()).toMatchObject({calls:2,maxActive:2});
    expect(batchWall).toBeLessThanOrEqual(directWall);
    vi.useRealTimers();
  });

  it('backs off after 429 and never dispatches queued work during cooldown',async()=> {
    vi.useFakeTimers();const calls=[];
    const batch=createTextBatcher(async(path,body)=>{calls.push(body.pages);return {status:429,body:{error:'busy',retryAfterMs:1000}};},{waitMs:40,maxInFlight:1,adaptive:true});
    const first=batch.enqueueTextPage(page(0));await vi.advanceTimersByTimeAsync(40);expect((await first).status).toBe(429);
    const second=batch.enqueueTextPage(page(1));await vi.advanceTimersByTimeAsync(40);expect(calls).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1000);expect((await second).status).toBe(429);expect(calls).toHaveLength(2);vi.useRealTimers();
  });
});

describe('v3 chapter chunking', () => {
  it('holds an ahead page while more pages of the chapter are still in analysis', async () => {
    vi.useFakeTimers();
    const calls = [];
    let expected = 1;
    const batch = createTextBatcher(async (path, body) => { calls.push(body.pages?.length ?? 1); return body.pages ? batchReply(body) : { status: 200, body: { regions: body.regions } }; },
      { waitMs: 40, chunkWaitMs: 2000, expectMore: () => expected });
    const a = batch.enqueueTextPage(page(0));
    await vi.advanceTimersByTimeAsync(500);
    expect(calls).toHaveLength(0);
    expected = 0;
    const b = batch.enqueueTextPage(page(1));
    await vi.advanceTimersByTimeAsync(40);
    await Promise.all([a, b]);
    expect(calls).toEqual([2]);
    expect((await a).lunaPerf.pagesPerBatch).toBe(2);
    vi.useRealTimers();
  });

  it('never waits past the chunk deadline even if the hint is stale', async () => {
    vi.useFakeTimers();
    const calls = [];
    const batch = createTextBatcher(async (path, body) => { calls.push(path); return { status: 200, body: { regions: body.regions } }; },
      { waitMs: 40, chunkWaitMs: 1500, expectMore: () => 5 });
    const a = batch.enqueueTextPage(page(0));
    await vi.advanceTimersByTimeAsync(1400);
    expect(calls).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(150);
    await a;
    expect(calls).toEqual(['/v1/translate/text']);
    vi.useRealTimers();
  });

  it('poke releases a held batch as soon as nothing more is expected', async () => {
    vi.useFakeTimers();
    const calls = [];
    let expected = 2;
    const batch = createTextBatcher(async (path, body) => { calls.push(path); return { status: 200, body: { regions: body.regions } }; },
      { waitMs: 40, chunkWaitMs: 4000, expectMore: () => expected });
    const a = batch.enqueueTextPage(page(0));
    await vi.advanceTimersByTimeAsync(300);
    expected = 0;
    batch.poke();
    await vi.advanceTimersByTimeAsync(0);
    await a;
    expect(calls).toHaveLength(1);
    vi.useRealTimers();
  });

  it('visible pages ignore chunking entirely', async () => {
    const calls = [];
    const batch = createTextBatcher(async (path, body) => { calls.push(path); return { status: 200, body: { regions: body.regions } }; },
      { chunkWaitMs: 4000, expectMore: () => 9 });
    await batch.enqueueTextPage(page(0), { interactive: true });
    expect(calls).toEqual(['/v1/translate/text']);
  });
});

describe('waiting never spins (a zero timer that fires again and again is heat on a phone)',()=> {
  const sse=body=>({status:200,response:new Response(`${body.pages.map(p=>JSON.stringify({t:'page',pageHash:p.pageHash,status:200,body:{regions:p.regions}})).join('\n')}\n{"t":"done"}\n`,{headers:{'content-type':'application/x-ndjson'}})});

  it('a page about to be read leaves at once with the page that was waiting for company',async()=> {
    vi.useFakeTimers();const calls=[];
    const batch=createTextBatcher(async()=>({status:404}),{waitMs:40,chunkWaitMs:2500,expectMore:()=>5,streamRequest:async(_p,body)=>{calls.push(body.pages.length);return sse(body);}});
    void batch.enqueueTextPage(page(0));void batch.enqueueTextPage(page(1),{soon:true});
    const timers=vi.spyOn(globalThis,'setTimeout');
    await vi.advanceTimersByTimeAsync(200);
    expect(calls).toEqual([2]);
    expect(timers.mock.calls.length).toBeLessThan(10);
    vi.useRealTimers();
  });

  it('overdue background pages sleep while the last place is kept for the reader',async()=> {
    vi.useFakeTimers();let open=0;
    const batch=createTextBatcher(async()=>({status:404}),{waitMs:40,maxInFlight:2,startInFlight:2,streamRequest:()=>{open++;return new Promise(()=>{});}});
    void batch.enqueueTextPage(page(0),{soon:true});await vi.advanceTimersByTimeAsync(60);
    void batch.enqueueTextPage(page(1),{background:true});await vi.advanceTimersByTimeAsync(20_000);
    const timers=vi.spyOn(globalThis,'setTimeout');
    await vi.advanceTimersByTimeAsync(200);
    expect(open).toBe(1);
    expect(timers.mock.calls.length).toBeLessThan(5);
    vi.useRealTimers();
  });
});

describe('a second reading is its own question',()=> {
  const sse=body=>({status:200,response:new Response(`${body.pages.map(p=>JSON.stringify({t:'page',pageHash:p.pageHash,status:200,body:{regions:p.regions.map(r=>({id:r.id,arabic:r.reread??'first',kind:'speech'}))}})).join('\n')}\n{"t":"done"}\n`,{headers:{'content-type':'application/x-ndjson'}})});
  const crop=(i,reread)=>({...page(i),regions:[{id:'k1',source:'',crop:1,kind:'free',box:[0,0,9,9],...(reread?{reread}:{})}]});

  it('a touch on a region whose first question is still in flight waits for it, then asks: it never takes the first answer as its own',async()=> {
    const calls=[];let land;
    const batch=createTextBatcher(async()=>({status:404}),{waitMs:0,streamRequest:(_p,body)=>{calls.push(body.pages[0].regions[0].reread??'first');return calls.length===1?new Promise(r=>{land=()=>r(sse(body));}):Promise.resolve(sse(body));}});
    const first=batch.enqueueTextPage(crop(0),{interactive:true});
    const touch=batch.enqueueTextPage(crop(0,'touch'),{interactive:true});
    await new Promise(r=>setTimeout(r,10));
    expect(calls).toEqual(['first']);
    land();
    expect((await first).body.regions[0].arabic).toBe('first');
    expect((await touch).body.regions[0].arabic).toBe('touch');
    expect(calls).toEqual(['first','touch']);
  });
});
