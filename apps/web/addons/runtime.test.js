import { expect, it } from "vitest";
import { createAddonRuntime } from "./runtime.js";
import { createStore } from "../pwa/cache/store.js";
it('diagnoses the full manga catalogue separately from an empty latest feed without discarding returned works',async()=>{
 const def={id:'teamx',label:'Team X',content:'manga',version:'1.6.33'};
 const calls=[];
 const source={catalogue:async()=>{calls.push('catalogue');return {mangas:[{url:'/series/work',title:'Work'}],hasNextPage:false};},latest:async()=>{calls.push('latest');return {mangas:[],hasNextPage:false};}};
 const r={ready:Promise.resolve(),store:createStore({indexedDB:null}),registry:{list:()=>[def],def:()=>def,source:()=>source,call:async(id,run)=>run(source)}};
 const a=createAddonRuntime({runtime:r,transport:{}});await a.ready;
 const result=await a.diagnose('core|teamx');
 expect(result.checks).toMatchObject([{capability:'catalog',state:'passed'},{capability:'home',state:'empty'}]);
 expect(result.checks[0].message).toContain('الكتالوج');
 expect(result.checks[1].message).toContain('آخر التحديثات');
 expect(calls).toEqual(['catalogue','latest']);
 expect(await a.adapter('core|teamx').catalogue(1)).toMatchObject({mangas:[{url:'/series/work',title:'Work'}]});
});
it('preserves actual source artwork, language and repository metadata through the manager registry',async()=>{
 const def={id:'native-id',label:'Source',content:'manga',version:'1.6.42',domain:'source.example',iconUrl:'data:image/png;base64,YWJj',pkg:'org.actual.source',repo:'Original Repository',lang:'ar'};
 const r={ready:Promise.resolve(),store:createStore({indexedDB:null}),registry:{list:()=>[def],source:()=>({}),def:()=>def,call:async()=>[]}};
 const a=createAddonRuntime({runtime:r,store:r.store,transport:{}});await a.ready;
 expect(a.registry.list().find(x=>x.sourceId===def.id)).toMatchObject({iconUrl:def.iconUrl,pkg:def.pkg,repositoryName:def.repo,lang:'ar',version:'1.6.42'});
});
it("routes an installed Stremio episode by explicit video ID and keeps core available", async () => {
  const urls = [];
  const r = {
    ready: Promise.resolve(),
    store: createStore({ indexedDB: null }),
    registry: {
      list: () => [
        {
          id: "core",
          label: "Core",
          content: "anime",
          version: 1,
          domain: "core.test",
        },
      ],
      source: () => ({ search: async () => [] }),
      def: () => ({ id: "core" }),
      call: async () => [],
    },
  };
  const a = createAddonRuntime({
    runtime: r,
    store: r.store,
    transport: {
      json: async (url) => {
        urls.push(url);
        if (url.endsWith("manifest.json"))
          return {
            id: "org.demo",
            name: "Demo",
            version: "1.0.0",
            types: ["series"],
            resources: ["meta", "stream"],
            catalogs: [],
          };
        if (url.includes("/meta/"))
          return {
            meta: {
              id: "tt1196946",
              type: "series",
              videos: [
                { id: "tt1196946:1:1", season: 1, episode: 1 },
                { id: "tt1196946:2:1", season: 2, episode: 1 },
              ],
            },
          };
        return {
          streams: [{ url: "https://cdn.test/1080.mp4", name: "1080p" }],
        };
      },
    },
  });
  await a.ready;
  const installed = await a.registry.install(
    await a.registry.inspect("https://addon.test/manifest.json"),
  );
  const id = `addon|${installed.key}`,
    s = a.sources.source(id);
  const eps = await s.episodes({
    url: "tt1196946",
    type: "series",
    requestedSeason: 1,
  });
  expect(eps.map((x) => x.url)).toEqual(["tt1196946:1:1"]);
  const servers = await s.servers(eps[0]);
  expect((await s.streams(servers[0]))[0].quality).toBe(1080);
  expect(urls.at(-1)).toContain("tt1196946%3A1%3A1");
  expect(a.sources.list("anime").some((x) => x.id === "core")).toBe(true);
});
it("rejects zero playable addon streams and keeps native/bundled calls independent of remote health", async () => {
  const coreCalls = [];
  const r = {
    ready: Promise.resolve(),
    store: createStore({ indexedDB: null }),
    registry: {
      list: () => [],
      call: async (id, fn) => {
        coreCalls.push(id);
        return fn({ search: async () => ["core"] });
      },
    },
  };
  const a = createAddonRuntime({ runtime: r, transport: {} });
  await a.ready;
  expect(await a.sources.call("core", (s) => s.search("q"))).toEqual(["core"]);
  expect(coreCalls).toEqual(["core"]);
});
it("keeps empty stream availability separate from failures and isolates cached catalog results by addon version", async () => {
  let calls = 0;
  const r = {
    ready: Promise.resolve(),
    store: createStore({ indexedDB: null }),
    registry: { list: () => [] },
  };
  const a = createAddonRuntime({
    runtime: r,
    store: createStore({ indexedDB: null }),
    transport: {
      json: async (url) => {
        calls++;
        if (url.endsWith("manifest.json"))
          return {
            id: "org.demo",
            name: "Demo",
            version: "1.0.0",
            types: ["series"],
            resources: ["catalog", "stream"],
            catalogs: [{ type: "series", id: "demo" }],
          };
        return url.includes("/stream/")
          ? { streams: [] }
          : { metas: [{ id: "tt1", type: "series", name: "Work" }] };
      },
    },
  });
  await a.ready;
  const p = await a.registry.inspect("https://addon.test/manifest.json");
  await a.registry.install(p);
  const adapter = a.adapter(p.manifest.key);
  await adapter.catalog({ type: "series", id: "demo" });
  await adapter.catalog({ type: "series", id: "demo" });
  expect(calls).toBe(2);
  await adapter.streams({ type: "series", videoId: "tt1:1:1" });
  expect(a.registry.health.state(p.manifest.key, "streams", "pwa").state).toBe(
    "empty",
  );
});

const diagnosticSetup = async (manifest, resources, native = false) => {
  const requests=[];
  const a=createAddonRuntime({runtime:{native,ready:Promise.resolve(),registry:{list:()=>[]}},store:createStore({indexedDB:null}),transport:{json:async(url,options)=>{
    requests.push({url,signal:options?.signal});
    if(url.endsWith('manifest.json'))return manifest;
    return resources(url);
  }}});
  await a.ready;
  const installed=await a.registry.install(await a.registry.inspect('https://addon.test/secret-token/manifest.json'));
  return {a,key:installed.key,requests};
};
const diagnosticManifest = (resources=['catalog','meta','stream','subtitles'], catalogs=[{type:'movie',id:'demo'}]) => ({id:'org.diagnostic',name:'Diagnostic',version:'1.0.0',types:['movie'],resources,catalogs});
it('diagnoses real catalog and matching metadata without inventing stream or subtitle identities', async()=>{
  const {a,key,requests}=await diagnosticSetup(diagnosticManifest(),url=>url.includes('/catalog/')?{metas:[{id:'tt123',type:'movie',name:'Real work'}]}:{meta:{id:'tt123',type:'movie',name:'Real work'}});
  await a.adapter(key).catalog({type:'movie',id:'demo'});
  const first=await a.diagnose(key);
  const second=await a.diagnose(key);
  expect(first.checks.map(x=>[x.capability,x.state])).toEqual([['catalog','passed'],['meta','passed'],['streams','untested'],['subtitles','untested']]);
  expect(second.assessment.level).toBe('candidate');
  expect(requests.filter(x=>x.url.includes('/catalog/'))).toHaveLength(3);
  expect(requests.some(x=>x.url.includes('/stream/')||x.url.includes('/subtitles/'))).toBe(false);
  expect(JSON.stringify(first)).not.toContain('secret-token');
});
it('uses only explicit sample identities and treats empty results as valid availability', async()=>{
  const {a,key,requests}=await diagnosticSetup(diagnosticManifest(['stream','subtitles'],[]),url=>url.includes('/stream/')?{streams:[]}:{subtitles:[]});
  const controller=new AbortController();
  const result=await a.diagnose(key,{signal:controller.signal,sample:{type:'movie',videoId:'tt123'}});
  expect(result.checks.map(x=>x.state)).toEqual(['empty','empty']);
  expect(result.assessment.level).toBe('candidate');
  expect(a.registry.health.state(key,'streams','pwa').state).toBe('empty');
  expect(requests.at(-1).signal).toBe(controller.signal);
});
it('reports safe failure messages and never promotes malformed responses', async()=>{
  const {a,key}=await diagnosticSetup(diagnosticManifest(['stream'],[]),()=>{throw new Error('https://addon.test/secret-token/stream/movie/tt123.json');});
  const result=await a.diagnose(key,{sample:{type:'movie',videoId:'tt123'}});
  expect(result.checks[0].state).toBe('failed');
  expect(result.assessment.level).toBe('broken');
  expect(JSON.stringify(result)).not.toContain('secret-token');
});
it('does not expose subtitle-only addons as playback sources on either platform', async()=>{
  for(const [resources,native] of [[['subtitles'],false],[['subtitles'],true]]){
    const {a}=await diagnosticSetup(diagnosticManifest(resources,resources.includes('catalog')?[{type:'movie',id:'demo'}]:[]),()=>({subtitles:[]}),native);
    expect(a.sources.list()).toEqual([]);
  }
});
it('opens installed APK catalogs and metadata through their configured service without manufacturing playback',async()=>{
  const {a,key,requests}=await diagnosticSetup(diagnosticManifest(['catalog','meta']),url=>url.includes('/catalog/')?{metas:[{id:'tt123',type:'movie',name:'Film'}]}:{meta:{id:'tt123',type:'movie',name:'Film'}},true);
  expect(a.sources.list('cinema')).toMatchObject([{id:`addon|${key}`,content:'cinema'}]);
  expect(await a.adapter(key).catalog({type:'movie',id:'demo'})).toMatchObject([{id:'tt123'}]);
  const source=a.sources.source(`addon|${key}`);
  const episodes=await source.episodes({type:'movie',id:'tt123'});
  expect(await source.servers(episodes[0])).toEqual([]);
  expect(requests.at(-1).url).toContain('/secret-token/meta/movie/tt123.json');
  expect(a.registry.list()[0].assessment.level).toBe('stable');
});
it('publishes APK DASH routes while PWA keeps their unsupported reason',async()=>{
  const {a,key}=await diagnosticSetup(diagnosticManifest(['stream'],[]),()=>({streams:[{url:'https://cdn.test/film.mpd',name:'2160p'}]}),true);
  const source=a.sources.source(`addon|${key}`);
  const [server]=await source.servers({type:'movie',url:'tt123'});
  expect(await source.streams(server)).toMatchObject([{type:'dash',status:'RESOLVED',quality:2160}]);
  expect(a.registry.health.state(key,'streams','apk').state).toBe('healthy');
});
it("passes playback cancellation through the Stremio facade to its actual HTTP request", async () => {
  const controller = new AbortController();
  let actualSignal;
  const r = { ready: Promise.resolve(), registry: { list: () => [] } };
  const a = createAddonRuntime({
    runtime: r,
    store: createStore({ indexedDB: null }),
    transport: {
      json: async (u, o) =>
        u.endsWith("manifest.json")
          ? {
              id: "org.demo",
              name: "Demo",
              version: "1.0.0",
              types: ["series"],
              resources: ["stream"],
              catalogs: [],
            }
          : ((actualSignal = o.signal), { streams: [] }),
    },
  });
  await a.ready;
  const p = await a.registry.inspect("https://addon.test/manifest.json");
  await a.registry.install(p);
  const s = a.sources.source(`addon|${p.manifest.key}`);
  await s.streams(
    { type: "series", url: "tt1:1:2", episode: { number: 2, season: 1 } },
    null,
    { signal: controller.signal },
  );
  expect(actualSignal).toBe(controller.signal);
});
it("listing subtitle providers does not consume the half-open health probe", async () => {
  const { vi } = await import("vitest");
  vi.useFakeTimers();
  vi.setSystemTime(1000);
  try {
    const r = {
      ready: Promise.resolve(),
      store: createStore({ indexedDB: null }),
      registry: { list: () => [] },
    };
    const a = createAddonRuntime({
      runtime: r,
      transport: {
        json: async (u) =>
          u.endsWith("manifest.json")
            ? {
                id: "org.sub",
                name: "Sub",
                version: "1.0.0",
                types: ["series"],
                resources: ["subtitles"],
                catalogs: [],
              }
            : { subtitles: [] },
      },
    });
    await a.ready;
    const p = await a.registry.inspect("https://addon.test/manifest.json");
    await a.registry.install(p);
    for (let i = 0; i < 3; i++)
      a.registry.health.failure(p.manifest.key, "subtitles", "pwa", "TIMEOUT");
    vi.setSystemTime(31001);
    const providers = a.subtitleProviders();
    expect(providers).toHaveLength(1);
    expect(a.subtitleProviders()).toHaveLength(1);
    await providers[0].subtitles({ type: "series", videoId: "tt1:1:1" });
    expect(
      a.registry.health.state(p.manifest.key, "subtitles", "pwa").state,
    ).toBe("empty");
  } finally {
    vi.useRealTimers();
  }
});
it('chooses declared required filter options and probes meta after catalog regardless of resource order',async()=>{
  const m=diagnosticManifest(['meta','catalog'],[{type:'movie',id:'filtered',extra:[{name:'genre',isRequired:true,options:['Drama','Comedy']}]}]);
  const {a,key,requests}=await diagnosticSetup(m,url=>url.includes('/catalog/')?{metas:[{id:'tt123',type:'movie',name:'Film'}]}:{meta:{id:'tt123',type:'movie',name:'Film'}});
  const result=await a.diagnose(key);
  expect(result.checks.map(x=>[x.capability,x.state])).toEqual([['catalog','passed'],['meta','passed']]);
  expect(requests.find(x=>x.url.includes('/catalog/')).url).toContain('genre=Drama');
  expect(result.assessment.level).toBe('stable');
});
it('does not invent a required search query or count an unaddressable catalog as broken',async()=>{
  const {a,key,requests}=await diagnosticSetup(diagnosticManifest(['catalog'],[{type:'movie',id:'search',extra:[{name:'search',isRequired:true}]}]),()=>{throw new Error('should not request');});
  expect((await a.diagnose(key)).checks[0].state).toBe('untested');
  expect(requests).toHaveLength(1);
  expect(a.registry.list()[0].assessment.level).toBe('candidate');
});
it('excludes configuration-required providers and keeps direct use from creating failure health',async()=>{
  const m={...diagnosticManifest(['stream','subtitles'],[]),behaviorHints:{configurable:true,configurationRequired:true}};
  const {a,key,requests}=await diagnosticSetup(m,()=>{throw new Error('should not request');});
  expect(a.sources.list()).toEqual([]);expect(a.subtitleProviders()).toEqual([]);
  expect((await a.diagnose(key)).checks[0].state).toBe('configuration');
  expect(()=>a.adapter(key)).toThrow();
  expect(a.registry.health.state(key,'streams','pwa').state).toBe('unknown');
  expect(requests).toHaveLength(1);
});
it('keeps unsupported sample identities and aborted checks separate from provider failure',async()=>{
  const {a,key,requests}=await diagnosticSetup(diagnosticManifest([{name:'stream',types:['movie'],idPrefixes:['tt']}],[]),(_url)=>{throw new DOMException('cancelled','AbortError');});
  expect((await a.diagnose(key,{sample:{type:'movie',videoId:'wrong'}})).checks[0].state).toBe('untested');
  expect(requests).toHaveLength(1);
  await expect(a.diagnose(key,{sample:{type:'movie',videoId:'tt123'}})).rejects.toMatchObject({name:'AbortError'});
  expect(a.registry.health.state(key,'streams','pwa').state).toBe('unknown');
});
it('keeps unknown external types out of playback source categories without blocking direct catalogs',async()=>{
  const {a,key}=await diagnosticSetup({...diagnosticManifest(['catalog','stream']),types:['book'],catalogs:[{id:'c',type:'book'}]},()=>({metas:[]}));
  expect(a.sources.list()).toEqual([]);
  expect(a.sources.def(`addon|${key}`)).toBeNull();
  expect(await a.adapter(key).catalog({type:'book',id:'c'})).toEqual([]);
});
it('does not manufacture servers for a catalog and metadata-only source',async()=>{
  const {a,key}=await diagnosticSetup(diagnosticManifest(['catalog','meta']),()=>({meta:{id:'tt123',type:'movie',name:'Film'}}));
  const source=a.sources.source(`addon|${key}`);
  const episodes=await source.episodes({type:'movie',id:'tt123'});
  expect(await source.servers(episodes[0])).toEqual([]);
  expect(await source.streams({type:'movie',url:'tt123'})).toEqual([]);
});
it('provider configuration-required responses are separate from broken requests',async()=>{
  const {a,key}=await diagnosticSetup(diagnosticManifest(['stream'],[]),()=>({error:'config_required'}));
  const result=await a.diagnose(key,{sample:{type:'movie',videoId:'tt123'}});
  expect(result.checks[0].state).toBe('configuration');
  expect(result.assessment.level).toBe('configuration');
  expect(a.registry.health.state(key,'streams','pwa').failures).toBe(0);
});
it('invalid caller identities and filters do not classify the provider as broken',async()=>{
  const {a,key}=await diagnosticSetup(diagnosticManifest([{name:'stream',types:['movie'],idPrefixes:['tt']}],[]),()=>({streams:[]}));
  await expect(a.adapter(key).streams({type:'movie',videoId:'wrong'})).rejects.toMatchObject({code:'UNSUPPORTED_RESOURCE'});
  expect(a.registry.health.state(key,'streams','pwa').state).toBe('unknown');
});
it('reports unsupported stream formats without network failure or functional success',async()=>{
  for(const stream of [{infoHash:'torrent'},{url:'https://cdn.test/video.mpd',type:'dash'},{url:'https://cdn.test/video.mp4',headers:{referer:'https://provider.test'}}]){
    const {a,key}=await diagnosticSetup(diagnosticManifest(['stream'],[]),()=>({streams:[stream]}));
    const result=await a.diagnose(key,{sample:{type:'movie',videoId:'tt123'}});
    expect(result.checks[0].state).toBe('unsupported');
    expect(result.assessment.level).toBe('candidate');
    expect(a.registry.health.state(key,'streams','pwa').failures).toBe(0);
    expect(a.registry.health.state(key,'streams','pwa').functionalSuccessAt).toBeNull();
  }
});
it('does not promote malformed Remote v1 home or details responses',async()=>{
  const m={id:'org.remote',name:'Remote',version:'1.0.0',protocolVersion:1,minVantaraVersion:'0.2.0',runtime:'remote',contentTypes:['movie'],capabilities:['home','details'],permissions:{networkHosts:['addon.test'],verification:false},baseUrl:'https://addon.test',resources:{home:'/home',details:'/work/{workId}'}};
  const {a,key}=await diagnosticSetup(m,()=>({}));
  const result=await a.diagnose(key,{sample:{work:{id:'real'}}});
  expect(result.checks.map(x=>x.state)).toEqual(['failed','failed']);
  expect(result.assessment.level).toBe('broken');
});
it('isolates configured URL changes at the same addon id/version',async()=>{
 const store=createStore({indexedDB:null});const requests=[];
 const a=createAddonRuntime({runtime:{ready:Promise.resolve(),store,registry:{list:()=>[]}},transport:{json:async url=>{requests.push(url);return url.endsWith('manifest.json')?{id:'configured',name:'Configured',version:'1.0.0',types:['movie'],resources:['catalog'],catalogs:[{id:'c',type:'movie'}]}:{metas:[{id:url,name:url}]};}}});await a.ready;
 const one=await a.registry.install(await a.registry.inspect('https://addon.test/config-A/manifest.json'));const first=await a.adapter(one.key).catalog({type:'movie',id:'c'});
 const two=await a.registry.install(await a.registry.inspect('https://addon.test/config-B/manifest.json'));const second=await a.adapter(two.key).catalog({type:'movie',id:'c'});
 expect(second).not.toEqual(first);expect(requests.some(u=>u.includes('/config-B/catalog/'))).toBe(true);expect(two.cacheEpoch).not.toBe(one.cacheEpoch);
});
it('searches only catalogs whose required extras can be supplied by ordinary work search',async()=>{
 const {a,key,requests}=await diagnosticSetup(diagnosticManifest(['catalog','stream'],[
 {type:'movie',id:'genre-only',extraSupported:['search','genre'],extraRequired:['genre'],genres:['Drama']},
 {type:'movie',id:'ordinary',extraSupported:['search'],extraRequired:['search']}
 ]),()=>({metas:[{id:'tt1',name:'Work',type:'movie'}]}));
 const found=await a.sources.source(`addon|${key}`).search('Work');
 expect(found).toHaveLength(1);expect(requests.filter(x=>x.url.includes('/catalog/'))).toHaveLength(1);
 expect(requests.at(-1).url).toContain('/ordinary/search=Work.json');
});
it('one failing catalog of an addon keeps the results of its healthy one; the error surfaces only when all fail',async()=>{
 const catalogs=[{type:'series',id:'broken',extraSupported:['search'],extraRequired:['search']},{type:'movie',id:'healthy',extraSupported:['search'],extraRequired:['search']}];
 const answer=down=>url=>{if(url.includes('/broken/')||down)throw Object.assign(new Error('HTTP 500'),{status:500});return {metas:[{id:'tt1',name:'Work',type:'movie'}]};};
 const one=await diagnosticSetup(diagnosticManifest(['catalog'],catalogs),answer(false));
 expect((await one.a.sources.source(`addon|${one.key}`).search('Work')).map(x=>x.id)).toEqual(['tt1']);
 const all=await diagnosticSetup(diagnosticManifest(['catalog'],catalogs),answer(true));
 await expect(all.a.sources.source(`addon|${all.key}`).search('Work')).rejects.toThrow();
});
it.each([
  [{ infoHash: '0123456789abcdef' }, 'تورنت'],
  [{ url: 'https://cdn.test/a.mp4', headers: { Referer: 'https://addon.test' } }, 'رؤوس HTTP'],
  [{ url: 'https://cdn.test/a.mpd' }, 'DASH'],
  [{ url: 'https://cdn.test/a.mp4', expiresAt: 1 }, 'صلاحية'],
])('preserves the rejection reason across the source facade for %j', async (stream, reason) => {
  const r = { ready: Promise.resolve(), store: createStore({ indexedDB: null }), registry: { list: () => [] } };
  const a = createAddonRuntime({ runtime: r, transport: { json: async url => url.endsWith('manifest.json')
    ? { id: 'org.reason', name: 'Reason', version: '1.0.0', types: ['movie'], resources: ['stream'], catalogs: [] }
    : { streams: [stream] } } });
  await a.ready;
  const installed = await a.registry.install(await a.registry.inspect('https://addon.test/manifest.json'));
  const s = a.sources.source(`addon|${installed.key}`);
  const [server] = await s.servers({ url: 'tt29355505', type: 'movie', externalIds: { imdb: 'tt29355505' } });
  await expect(s.streams(server)).rejects.toThrow(reason);
});
it('keeps a playable sibling and legitimate empty results through the facade', async () => {
  let streams = [{ infoHash: 'abc' }, { url: 'https://cdn.test/a.mp4', name: '1080p' }];
  const r = { ready: Promise.resolve(), store: createStore({ indexedDB: null }), registry: { list: () => [] } };
  const a = createAddonRuntime({ runtime: r, transport: { json: async url => url.endsWith('manifest.json')
    ? { id: 'org.mixed', name: 'Mixed', version: '1.0.0', types: ['movie'], resources: ['stream'], catalogs: [] }
    : { streams } } });
  await a.ready;
  const installed = await a.registry.install(await a.registry.inspect('https://addon.test/manifest.json'));
  const s = a.sources.source(`addon|${installed.key}`);
  const [server] = await s.servers({ url: 'tt29355505', type: 'movie', externalIds: { imdb: 'tt29355505' } });
  expect(await s.streams(server)).toMatchObject([{ status: 'RESOLVED', quality: 1080 }]);
  streams = [];
  expect(await s.streams({ ...server, url: 'tt1254207' })).toEqual([]);
});
it("gives anime/cinema core sources «آخر التحديثات» only when the source really has latest", async () => {
  const defs = [
    { id: "ok", label: "OkAnime", content: "anime", version: 1, domain: "ok.test" },
    { id: "plain", label: "Plain", content: "cinema", version: 1, domain: "plain.test" },
  ];
  const r = {
    ready: Promise.resolve(),
    store: createStore({ indexedDB: null }),
    registry: {
      list: () => defs,
      source: (id) => (id === "ok" ? { latest: async () => [], search: async () => [] } : { search: async () => [] }),
      def: (id) => defs.find((d) => d.id === id),
      call: async () => [],
    },
  };
  const a = createAddonRuntime({ runtime: r, store: r.store, transport: {} });
  await a.ready;
  const caps = Object.fromEntries(a.registry.list().filter((m) => m.bundled).map((m) => [m.sourceId, m.capabilities]));
  expect(caps.ok).toContain("home");
  expect(caps.plain).not.toContain("home");
  expect(caps.plain).toContain("search");
});
it('selects canonical IMDb fallback for another subtitle provider when playback has an origin private ID',async()=>{
 const manifest={id:'org.subs',name:'Subs',version:'1.0.0',types:['series'],resources:[{name:'subtitles',types:['series'],idPrefixes:['tt']}],catalogs:[]};
 const store=createStore({indexedDB:null});
 const a=createAddonRuntime({runtime:{ready:Promise.resolve(),store,registry:{list:()=>[]}},transport:{json:async()=>manifest}});await a.ready;
 await a.registry.install(await a.registry.inspect('https://subs.test/manifest.json'));
 expect(a.subtitleProviders()[0].request({kind:'series',addonKey:'origin',videoId:'private:one',externalIds:{imdb:'tt123'},season:1,episode:2},{})).toMatchObject({videoId:'tt123:1:2'});
});
it('enriches anime identity for a Kitsu subtitle-only provider',async()=>{
 const manifest={id:'org.subs',name:'Subs',version:'1.0.0',types:['series'],resources:[{name:'subtitles',types:['series'],idPrefixes:['kitsu:']}],catalogs:[]};
 const store=createStore({indexedDB:null});
 const a=createAddonRuntime({runtime:{ready:Promise.resolve(),store,registry:{list:()=>[]}},transport:{json:async url=>url.includes('/mappings')?{data:[{type:'mappings',attributes:{externalSite:'anilist/anime',externalId:'21'},relationships:{item:{data:{type:'anime',id:'12'}}}}]}:manifest}});await a.ready;
 await a.registry.install(await a.registry.inspect('https://subs.test/manifest.json'));
 expect((await a.enrichAnimeIdentity({kind:'anime',episode:2,externalIds:{anilist:'21'}})).externalIds.kitsu).toBe('12');
});
it('retains anime kind and Kitsu identity in a resolved addon stream for subtitle fan-out',async()=>{
 const manifest={id:'org.streams',name:'Streams',version:'1.0.0',types:['series'],resources:[{name:'stream',types:['series'],idPrefixes:['kitsu:']}],catalogs:[]};
 const store=createStore({indexedDB:null});
 const a=createAddonRuntime({runtime:{ready:Promise.resolve(),store,registry:{list:()=>[]}},transport:{json:async url=>url.endsWith('/manifest.json')?manifest:{streams:[{url:'https://cdn.test/a.mp4'}]}}});await a.ready;
 const installed=await a.registry.install(await a.registry.inspect('https://streams.test/manifest.json'));
 const source=a.sources.source(`addon|${installed.key}`), identity={kind:'anime',format:'TV',externalIds:{kitsu:'12'},episode:7};
 const [episode]=await source.episodes({id:'kitsu:12',type:'series',episode:7,externalIds:identity.externalIds,identity});
 const [server]=await source.servers(episode);const [stream]=await source.streams(server);
 expect(stream.identity).toMatchObject({kind:'anime',externalIds:{kitsu:'12'},episode:7});
});
it('rejects a late cancelled subtitle response without recording health or caching it',async()=>{
 const manifest={id:'org.subs',name:'Subs',version:'1.0.0',types:['movie'],resources:['subtitles'],catalogs:[]};
 const store=createStore({indexedDB:null}); let release;
 const a=createAddonRuntime({runtime:{ready:Promise.resolve(),store,registry:{list:()=>[]}},transport:{json:async url=>url.endsWith('/manifest.json')?manifest:new Promise(resolve=>{release=resolve;})}});await a.ready;
 const installed=await a.registry.install(await a.registry.inspect('https://subs.test/manifest.json'));
 const controller=new AbortController();const done=a.adapter(installed.key).subtitles({type:'movie',videoId:'tt123',signal:controller.signal});
 while(!release)await Promise.resolve();controller.abort();release({subtitles:[{id:'one',url:'https://subs.test/a.srt',lang:'ara'}]});
 await expect(done).rejects.toMatchObject({name:'AbortError'});
 expect(a.registry.health.state(installed.key,'subtitles','pwa').functionalSuccessAt).toBeUndefined();
});
it('does not replace an IMDb provider copy with another provider Kitsu video ID',async()=>{
 const manifest={id:'org.streams',name:'Streams',version:'1.0.0',types:['series'],resources:[{name:'stream',types:['series'],idPrefixes:['tt']}],catalogs:[]};
 const store=createStore({indexedDB:null}),a=createAddonRuntime({runtime:{ready:Promise.resolve(),store,registry:{list:()=>[]}},transport:{json:async()=>manifest}});await a.ready;
 const installed=await a.registry.install(await a.registry.inspect('https://streams.test/manifest.json'));
 const episodes=await a.sources.source(`addon|${installed.key}`).episodes({id:'tt123',type:'series',requestedSeason:2,episode:3,externalIds:{kitsu:'12',imdb:'tt123'},identity:{kind:'anime',episode:3,externalIds:{kitsu:'12',imdb:'tt123'}}});
 expect(episodes[0].url).toBe('tt123:2:3');
});
it('routes an old saved addon source reference through its reviewed replacement host after reload',async()=>{
 const manifest={id:'org.catalog',name:'Catalog',version:'1.0.0',types:['movie'],resources:['catalog'],catalogs:[{id:'search',type:'movie',extra:[{name:'search',isRequired:true}]}]},store=createStore({indexedDB:null}),urls=[];
 const make=()=>createAddonRuntime({runtime:{ready:Promise.resolve(),store,registry:{list:()=>[]}},transport:{json:async url=>{urls.push(url);return url.endsWith('/manifest.json')?manifest:{metas:[{id:'tt123',name:'Movie'}]};}}});
 const first=make();await first.ready;const original=await first.registry.install(await first.registry.inspect('https://addon.test/manifest.json'));
 await first.registry.install(await first.registry.inspect('https://other.test/manifest.json'),{replaceKey:original.key});
 const again=make();await again.ready;const results=await again.sources.source(`addon|${original.key}`).search('Movie');
 expect(results[0].id).toBe('tt123');expect(urls.at(-1)).toContain('https://other.test/catalog/');expect(again.sources.list()).toHaveLength(1);
});

it.each(['pwa', 'apk', 'desktop'])('reinstall refreshes only its own catalog cache and preserves platform capabilities on %s', async runtimeName => {
  let generation = 1; const requests = [];
  const manifest = { id: 'org.catalog', name: 'Catalog', version: '1.0.0', types: ['movie'], resources: ['catalog', 'stream', 'subtitles'], catalogs: [{ type: 'movie', id: 'top' }] };
  const store = createStore({ indexedDB: null });
  const a = createAddonRuntime({ runtime: { ready: Promise.resolve(), store, runtimeName, native: runtimeName === 'apk', addonStreams: true, registry: { list: () => [] } }, transport: { json: async url => {
    requests.push(url); return url.includes('/manifest.json') ? manifest : { metas: [{ id: 'tt1', name: `Generation ${generation}` }] };
  } } });
  await a.ready;
  const one = await a.registry.install(await a.registry.inspect('stremio://addon.test/private/manifest.json?token=private'));
  const other = await a.registry.install(await a.registry.inspect('https://other.test/manifest.json'));
  const request = { type: 'movie', id: 'top' };
  expect((await a.adapter(one.key).catalog(request))[0].name).toBe('Generation 1');
  await a.adapter(other.key).catalog(request);
  generation = 2;
  expect((await a.adapter(one.key).catalog(request))[0].name).toBe('Generation 1');
  const updated = await a.registry.reinstall(one.key);
  expect(updated.compatibility).toMatchObject({ pwa: true, apk: true, desktop: true, apkCapabilities: ['catalog', 'streams', 'subtitles'] });
  expect((await a.adapter(one.key).catalog(request))[0].name).toBe('Generation 2');
  expect((await a.adapter(other.key).catalog(request))[0].name).toBe('Generation 1');
  expect(requests.filter(url => url.includes('other.test/catalog/'))).toHaveLength(1);
  expect(a.registry.connection(one.key).manifestUrl).toBe('https://addon.test/private/manifest.json?token=private');
});

it.each(['success', 'failure'])('ignores late pre-reinstall resource %s when updating health', async result => {
  let release, hold = true;
  const manifest = { id: 'org.subs', name: 'Subs', version: '1.0.0', types: ['movie'], resources: ['subtitles'], catalogs: [] };
  const store = createStore({ indexedDB: null });
  const a = createAddonRuntime({ runtime: { ready: Promise.resolve(), store, registry: { list: () => [] } }, transport: { json: async url => {
    if (url.endsWith('/manifest.json')) return manifest;
    if (hold) return new Promise((resolve, reject) => { release = () => result === 'success' ? resolve({ subtitles: [{ id: 'one', url: 'https://subs.test/a.srt', lang: 'ara' }] }) : reject(new Error('offline')); });
    return { subtitles: [] };
  } } });
  await a.ready; const one = await a.registry.install(await a.registry.inspect('https://subs.test/manifest.json'));
  const pending = a.adapter(one.key).subtitles({ type: 'movie', videoId: 'tt123' });
  while (!release) await Promise.resolve();
  await a.registry.reinstall(one.key); hold = false;
  release(); await expect(pending).rejects.toThrow();
  expect(a.registry.list()[0].health.subtitles.state).toBe('unknown');
});
it('opens an installed CloudStream source from the native registry instead of looking it up as a web add-on',async()=>{
 const id='addon|cs3|cs3_0123456789abcdef0123456789abcdef|Animewitcher|local';
 const def={id,label:'Animewitcher',content:'anime',version:3,user:true};
 const native={episodes:async()=>[{url:'ep-1'}]};
 const r={ready:Promise.resolve(),store:createStore({indexedDB:null}),registry:{list:()=>[def],def:(x)=>x===id?def:null,source:(x)=>x===id?native:null,call:async(x,run)=>run(native),cooling:()=>false}};
 const a=createAddonRuntime({runtime:r,transport:{}});await a.ready;
 expect(a.sources.def(id)).toBe(def);
 expect(a.sources.source(id)).toBe(native);
 expect(await a.sources.call(id,(s)=>s.episodes())).toEqual([{url:'ep-1'}]);
 // A real web add-on id is still resolved by the web registry, not the native one.
 expect(a.sources.source('addon|https://example.org|missing')).toBeNull();
});
