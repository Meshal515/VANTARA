import { describe, expect, it, vi } from 'vitest';
import { createDesktopEngine } from './engine.js';
import { createDesktopRuntime } from './runtime.js';

function fixture({ startError = null, replayClose = false } = {}) {
  let event;
  const starts = [], stops = [];
  const bridge = { platform: 'windows', requestResource: async () => ({ text: '{}', status: 200 }), startPlayback: async args => { starts.push(args); if (replayClose && starts.length > 1) event({ type: 'playback/closed', session: args.session }); if (startError) throw new Error(startError); return { started: true }; }, stopPlayback: async args => { stops.push(args); }, playbackCommand: async () => {}, onEvent: fn => { event = fn; return () => {}; } };
  let release = 0;
  const stream = { id: 'torrentio|0', status: 'RESOLVED', type: 'torrent', infoHash: 'a'.repeat(40), fileIdx: 0, quality: 1080, headers: {}, sources: [] };
  const source = { episodes: async () => [{ number: 1, season: 2, url: 'tt123:2:1', type: 'series' }], servers: async ep => [{ name: 'Torrentio', url: ep.url }], streams: async () => [stream] };
  const addons = { ready: Promise.resolve(), registry: { snapshot: () => ({ release: () => release++ }), list: () => [] }, sources: { source: () => source, def: () => ({ label: 'Torrentio' }), list: () => [] } };
  const engine = createDesktopEngine({ bridge, getRuntime: () => ({ addons, ready: Promise.resolve() }) });
  return { engine, bridge, starts, stops, stream, source, emit: e => event(e), release: () => release };
}
async function prepared(f) {
  const done = new Promise(resolve => f.engine.addListener('prepared', resolve));
  await f.engine.prepare({ session: 's', copies: [{ sourceId: 'addon|torrentio', id: 'tt123', requestedSeason: 2 }], episode: 1 });
  await done;
}
it('يختار سربًا حيًا بحجم معقول قبل تورنت ميت بنفس الجودة', async () => {
  const f = fixture();
  f.source.streams = async () => [
    {...f.stream, infoHash:'a'.repeat(40),title:'ميت\n👤 0 💾 40 GB'},
    {...f.stream, infoHash:'b'.repeat(40),title:'حي\n👤 500 💾 1.4 GB'},
  ];
  await prepared(f);
  const best = await f.engine.best({session:'s'});
  await f.engine.play({session:'s',candidate:best.candidate});
  expect(f.starts[0].candidate.infoHash).toBe('b'.repeat(40));
  await f.engine.closeSession({session:'s'});
});
it('ينتقل لسيرفر بديل من نفس الموضع بعد فشل التشغيل ويحفظ الجلسة', async () => {
  const f = fixture();
  f.source.streams = async () => [f.stream,{...f.stream,infoHash:'b'.repeat(40)}];
  await prepared(f);
  const best=await f.engine.best({session:'s'});
  await f.engine.play({session:'s',candidate:best.candidate,position:12000});
  f.emit({type:'playback/progress',session:'s',position:37000});
  f.emit({type:'playback/error',session:'s',message:'تعذر فتح الفيديو'});
  await vi.waitFor(()=>expect(f.starts).toHaveLength(2));
  expect(f.starts[1]).toMatchObject({position:37000,candidate:{infoHash:'b'.repeat(40)}});
  expect(f.release()).toBe(0);
  expect((await f.engine.routes({session:'s'})).routes[0].state).toBe('FAILED');
  await f.engine.closeSession({session:'s'});
});
it('لا تمسح إحصاءات السرب موضع الاستئناف قبل التبديل التلقائي', async () => {
  const f=fixture();f.source.streams=async()=>[f.stream,{...f.stream,infoHash:'b'.repeat(40)}];
  await prepared(f);const best=await f.engine.best({session:'s'});
  await f.engine.play({session:'s',candidate:best.candidate,position:12000});
  f.emit({type:'playback/progress',session:'s',position:37000,duration:100000});
  f.emit({type:'playback/progress',session:'s',peers:10,downloadSpeed:1000});
  f.emit({type:'playback/error',session:'s',message:'فشل'});
  await vi.waitFor(()=>expect(f.starts).toHaveLength(2));expect(f.starts[1].position).toBe(37000);
  await f.engine.closeSession({session:'s'});
});
it('يحاول كل مرشح مرة عند فشل الإقلاع ويبلغ الخطأ بعد نفادها', async () => {
  const f=fixture({startError:'فشل الإقلاع'}),errors=[];
  f.engine.addListener('playerError',e=>errors.push(e));
  f.source.streams=async()=>[f.stream,{...f.stream,infoHash:'b'.repeat(40)}];
  await prepared(f);const best=await f.engine.best({session:'s'});
  await expect(f.engine.play({session:'s',candidate:best.candidate,position:12000})).rejects.toThrow('فشل الإقلاع');
  expect(f.starts).toHaveLength(2);expect(errors).toHaveLength(1);expect(f.release()).toBe(0);await f.engine.closeSession({session:'s'});expect(f.release()).toBe(1);
});
it('يتجاهل المرشحين منتهية الصلاحية عند اختيار الأفضل', async () => {
  const f=fixture();f.source.streams=async()=>[{...f.stream,expiresAt:Date.now()-1},{...f.stream,infoHash:'b'.repeat(40),expiresAt:Date.now()+60000}];
  await prepared(f);const best=await f.engine.best({session:'s'});
  await f.engine.play({session:'s',candidate:best.candidate});expect(f.starts[0].candidate.infoHash).toBe('b'.repeat(40));
  await f.engine.closeSession({session:'s'});
});
it('لا يعرض ولا يشغل مصدرًا منتهيًا من قائمة التبديل اليدوي',async()=>{
  const f=fixture();f.source.streams=async()=>[{...f.stream,expiresAt:Date.now()-1},{...f.stream,infoHash:'b'.repeat(40),expiresAt:Date.now()+60000}];
  await prepared(f);const snap=await f.engine.routes({session:'s'}),expired=snap.routes[0].candidates[0];
  expect((await f.engine.playerState({session:'s'})).sources).toHaveLength(1);
  await expect(f.engine.play({session:'s',candidate:expired})).rejects.toThrow('صلاحية');
  await expect(f.engine.switchSource({session:'s',candidate:expired})).rejects.toThrow('صلاحية');
  expect(f.starts).toHaveLength(0);await f.engine.closeSession({session:'s'});
});
it('ينتظر المصدر الذي ما زال يتجهز بعد فشل السيرفر ثم يستأنف نفس الموضع',async()=>{
  const f=fixture(),late=deferred();
  f.source.servers=async()=>[{name:'الأول'},{name:'الثاني'}];
  f.source.streams=async server=>server.name==='الأول'?[f.stream]:late.promise;
  await f.engine.prepare({session:'s',copies:[{sourceId:'addon|torrentio',id:'tt123',requestedSeason:2}],episode:1});
  const best=await f.engine.best({session:'s'});
  await f.engine.play({session:'s',candidate:best.candidate,position:12000});
  f.emit({type:'playback/error',session:'s',message:'فشل'});
  expect(f.release()).toBe(0);
  late.resolve([{...f.stream,infoHash:'b'.repeat(40)}]);
  await vi.waitFor(()=>expect(f.starts).toHaveLength(2));expect(f.starts[1].position).toBe(12000);
  await f.engine.closeSession({session:'s'});
});
it('جلسة الغرفة تجهز المشغل متوقفًا وتعرض الجاهزية حتى يبدأ المضيف',async()=>{
  const f=fixture(),reports=[],lobbies=[];
  const room={status:'live',info:{mode:'sync'},isHost:true,canControl:true,roster:[{name:'صديق',state:'ready'}],clock:{serverNow:()=>Date.now()},timeline:{started:false,playing:false,pos:0,at:Date.now(),media:{key:'anime:owned#1'}},on:()=>()=>{},report:report=>reports.push(report),command() {}};
  f.engine.addListener('desktopTogether',lobby=>lobbies.push(lobby));
  await prepared(f);const choice=await f.engine.best({session:'s'});
  try{
    await f.engine.play({session:'s',candidate:choice.candidate,episode:1,together:{mediaPrefix:'anime:owned',session:{room,mode:'sync'},hub:{openPanel(){}}}});
    expect(f.starts[0].pause).toBe(true);
    f.emit({type:'playback/ready',session:'s'});
    expect(reports.some(report=>report.state==='ready')).toBe(true);
    expect(lobbies.some(lobby=>lobby.visible&&lobby.prepared)).toBe(true);
  }finally{await f.engine.closeSession({session:'s'});}
});
it('يجهز route دون autoplay ثم يمرر normalized candidate المختار كاملًا', async () => {
  const f = fixture();
  await prepared(f);
  const snap = await f.engine.routes({ session: 's' });
  expect(snap.routes).toMatchObject([{ state: 'READY', runtimeReady: true, sourceName: 'Torrentio', quality: 1080 }]);
  expect(f.starts).toEqual([]);
  const choice = await f.engine.pick({ session: 's', route: snap.routes[0].id });
  expect(await f.engine.best({ session: 's' })).toMatchObject(choice);
  await f.engine.play({ session: 's', candidate: choice.candidate, title: 'عنوان', animeId: 'tt123:2', episode: 1, position: 12500 });
  expect(f.starts[0]).toMatchObject({ session: 's', candidate: { ...f.stream, id: choice.candidate }, position: 12500, title: 'عنوان' });
});
it('يربط تقدم ms بالسياق وينظف الجلسة مرة واحدة ويمنع الأحداث المتأخرة', async () => {
  const f = fixture(), progress = [];
  f.engine.addListener('playback', e => progress.push(e));
  await prepared(f);
  const best = await f.engine.best({ session: 's' });
  await f.engine.play({ session: 's', candidate: best.candidate, animeId: 'tt123:2', episode: 1 });
  f.emit({ type: 'playback/progress', session: 's', position: 15000, duration: 900000 });
  expect(progress[0]).toMatchObject({ animeId: 'tt123:2', episode: 1, position: 15000, duration: 900000 });
  await f.engine.closeSession({ session: 's' });
  f.emit({ type: 'playback/progress', session: 's', position: 20000 });
  await f.engine.closeSession({ session: 's' });
  expect(f.release()).toBe(1);
  expect(f.stops).toEqual([{ session: 's' }]);
  expect(progress).toHaveLength(2);
  expect(progress[1]).toMatchObject({ final: true });
  await expect(f.engine.play({ session: 's', candidate: best.candidate })).rejects.toThrow('الجلسة');
});
it('يعرض خطأ native start في حدث واضح ويعيد الخطأ للمنادي', async () => {
  const f = fixture({ startError: 'تعذر إقلاع المشغل' }), errors = [];
  f.engine.addListener('playerError', e => errors.push(e));
  await prepared(f);
  const best = await f.engine.best({ session: 's' });
  await expect(f.engine.play({ session: 's', candidate: best.candidate })).rejects.toThrow('تعذر إقلاع المشغل');
  expect(errors).toMatchObject([{ session: 's', message: 'تعذر إقلاع المشغل' }]);
  await expect(f.engine.play({ session: 's', candidate: 'unknown' })).rejects.toThrow('المرشح');await f.engine.closeSession({session:'s'});
});
it('يبقي تورنت خارج core Android ويستعيد registry من التخزين الدائم', async () => {
  const data = new Map(), urls = [];
  const storage = { getItem: key => data.get(key) ?? null, setItem: (key, val) => data.set(key, val), removeItem: key => data.delete(key) };
  const bridge = { requestResource: async args => { urls.push(args); return { status: 200, text: JSON.stringify({ id: 'org.torrentio', name: 'Torrentio', version: '1.0.0', resources: ['stream'], types: ['movie'], catalogs: [] }) }; } };
  const one = createDesktopRuntime({ bridge, storage }); await one.addons.ready;
  await one.addons.registry.install(await one.addons.registry.inspect('https://torrentio.test/token?key=secret'));
  const two = createDesktopRuntime({ bridge, storage }); await two.addons.ready;
  expect(two.registry.list()).toEqual([]);
  expect(two.addons.registry.list()).toMatchObject([{ name: 'Torrentio', enabled: true }]);
  expect(urls[0]).toMatchObject({ url: 'https://torrentio.test/token/manifest.json?key=secret', json: true });
});

it('يبقي الجلسة عند استبدال المشغل بنفس session ولا يقبل إغلاق اللاعب السابق كنهاية الجديدة', async () => {
  const f = fixture({ replayClose: true }), progress = [];
  f.engine.addListener('playback', e => progress.push(e));
  await prepared(f);
  const best = await f.engine.best({ session: 's' });
  await f.engine.play({ session: 's', candidate: best.candidate, position: 1000 });
  await f.engine.play({ session: 's', candidate: best.candidate, position: 2000 });
  f.emit({ type: 'playback/progress', session: 's', position: 3000, duration: 10000 });
  expect((await f.engine.routes({ session: 's' })).routes).toHaveLength(1);
  expect(f.release()).toBe(0);
  expect(progress).toMatchObject([{ position: 3000, final: false }]);
});

function coreFixture({ pendingSearch = null, pendingProvider = null } = {}) {
  const events=[],commands=[],calls=[],starts=[];
  const source={search:async query=>pendingSearch?pendingSearch.promise:[{url:'/work/owned',title:query,thumbnail:'poster'}],episodes:async()=>[{url:'/episode/1',number:1}],servers:async()=>[{name:'Owned',key:'one'}],streams:async(_sv,publish)=>{const result=[{url:'https://video.example.com/owned.mp4',type:'mp4',referer:'https://source.example.com/',quality:720,subtitles:[{url:'https://subs.example.com/embedded.srt',lang:'ar',label:'عربية مضمنة'}]}];publish?.(result);return result;}};
  const def={id:'owned-core',label:'مصدر مملوك',content:'cinema'};
  const providers=[{key:'fixture-subtitles',name:'ترجمة مملوكة',subtitles:async()=>pendingProvider?pendingProvider.promise:[{url:'https://subs.example.com/discovered.srt',lang:'ar'}]}];
  const runtime={ready:Promise.resolve(),addons:{ready:Promise.resolve(),registry:{snapshot:()=>({release(){}})},sources:{list:content=>!content||content===def.content?[def]:[],def:()=>def,source:()=>source,call:async(id,fn)=>{calls.push(id);return fn(source);},cooling:()=>false},subtitleProviders:()=>providers}};
  let event;
  const bridge={onEvent:fn=>event=fn,startPlayback:async args=>{starts.push(args);return {started:true};},stopPlayback:async()=>{},playbackCommand:async args=>commands.push(args)};
  const engine=createDesktopEngine({bridge,getRuntime:()=>runtime});for(const name of ['searchHit','searchDone','prepared','playerError'])engine.addListener(name,data=>events.push({name,...data}));
  return {engine,events,commands,calls,starts,runtime,emit:e=>event(e)};
}
const deferred=()=>{let resolve;const promise=new Promise(r=>resolve=r);return {promise,resolve};};
const tick=()=>new Promise(r=>setTimeout(r,0));
async function episodeRaceFixture() {
  const f = coreFixture(), pending = deferred(), listeners = new Map();
  const source = f.runtime.addons.sources.source();
  source.episodes = async () => [1,2,3].map(number => ({number,url:String(number)}));
  source.servers = async ep => [{name:'Owned',number:ep.number}];
  source.streams = async server => { if(server.number===2)await pending.promise;return [{url:`https://video.example.com/${server.number}.mp4`}]; };
  const room = {status:'live',info:{mode:'sync'},timeline:{media:{key:'anime:owned#1'},started:false,playing:false,pos:0,at:0},roster:[],clock:{serverNow:()=>0},report(){},command(){},on(name,fn){const set=listeners.get(name)??new Set();set.add(fn);listeners.set(name,set);return()=>set.delete(fn);}};
  const handOff={room,mode:'sync'},hub={session:handOff,openPanel(){},onChange(fn){listeners.set('hub-change',new Set([fn]));return()=>listeners.get('hub-change').delete(fn);}};
  await f.engine.prepare({session:'episode-race',copies:[{sourceId:'owned-core',url:'/series'}],episode:1});await tick();
  const best=await f.engine.best({session:'episode-race'});
  await f.engine.play({session:'episode-race',candidate:best.candidate,episode:1,together:{session:handOff,hub,mediaPrefix:'anime:owned'}});
  const emit=(name,value)=>{for(const fn of [...listeners.get(name)??[]])fn(value);};
  const episode=number=>{room.timeline={...room.timeline,media:{key:`anime:owned#${number}`}};emit('state',{state:room.timeline});};
  return {...f,pending,room,hub,episode,roomEmit:emit};
}
it('تبديل 2 ثم 3 يبطل metadata القديمة ولا يعيد المشغل أو ينسب تقدم 3 إلى 2',async()=>{
  const f=await episodeRaceFixture(),progress=[];f.engine.addListener('playback',event=>progress.push(event));
  try {
    f.episode(2);await tick();f.episode(3);await tick();await tick();
    expect(f.starts.map(s=>s.candidate.url)).toEqual(['https://video.example.com/1.mp4','https://video.example.com/3.mp4']);
    expect((await f.engine.routes({session:'episode-race'})).done).toBe(true);
    f.pending.resolve();await tick();await tick();
    expect(f.starts).toHaveLength(2);
    expect((await f.engine.routes({session:'episode-race'})).routes.map(r=>r.id)).toEqual(['owned-core|/series|episode:3']);
    f.emit({type:'playback/progress',session:'episode-race',position:10000});expect(progress.at(-1).episode).toBe(3);
  } finally { await f.engine.closeSession({session:'episode-race'}); }
});
it('مغادرة الغرفة أثناء metadata تمنع إعادة تشغيل الحلقة المتأخرة',async()=>{
  const f=await episodeRaceFixture();
  try {
    f.episode(2);await tick();f.hub.session=null;f.room.status='closed';f.roomEmit('connection','closed');f.roomEmit('hub-change');
    f.pending.resolve();await tick();await tick();
    expect(f.starts).toHaveLength(1);
    expect((await f.engine.routes({session:'episode-race'})).routes.some(r=>r.state==='READY'&&r.id.includes('episode:2'))).toBe(false);
  } finally {await f.engine.closeSession({session:'episode-race'});}
});
it('أمر حلقة أحدث في نفس tick يحتفظ بنسخ العمل ولا ينتظر توقف الحلقة الملغاة',async()=>{
  const f=await episodeRaceFixture();
  try {
    f.episode(2);f.episode(3);await tick();await tick();f.pending.resolve();await tick();
    expect(f.starts.map(s=>s.candidate.url)).toEqual(['https://video.example.com/1.mp4','https://video.example.com/3.mp4']);
    expect((await f.engine.routes({session:'episode-race'})).done).toBe(true);
  } finally {await f.engine.closeSession({session:'episode-race'});}
});
it('يبحث في core cinema عبر sources.call ويعيد works وsearchHit بنفس العقد',async()=>{
  const f=coreFixture();
  expect(await f.engine.search({query:'عمل مملوك',content:'cinema'})).toMatchObject({works:[{title:'عمل مملوك',copies:[{sourceId:'owned-core',url:'/work/owned'}]}]});
  await f.engine.searchStream({query:'عمل مملوك',content:'cinema',searchId:'core-search'});await tick();
  expect(f.events).toContainEqual(expect.objectContaining({name:'searchHit',searchId:'core-search',sourceId:'owned-core',items:[expect.objectContaining({title:'عمل مملوك'})]}));
  expect(f.events).toContainEqual(expect.objectContaining({name:'searchDone',searchId:'core-search'}));expect(f.calls).toEqual(['owned-core','owned-core']);
});
it('يجهز فيلم core episode=-1 ويحفظ referer وينشر callback دون duplicate',async()=>{
  const f=coreFixture();await f.engine.prepare({session:'core-movie',copies:[{sourceId:'owned-core',url:'/work/owned'}],episode:-1});await tick();
  const routes=await f.engine.routes({session:'core-movie'});expect(routes.routes).toHaveLength(1);expect(routes.routes[0]).toMatchObject({state:'READY',sourceName:'مصدر مملوك',quality:720});
  const best=await f.engine.best({session:'core-movie'});expect(best.candidate).toBeTruthy();expect(f.calls.length).toBeGreaterThanOrEqual(3);
  await f.engine.play({session:'core-movie',candidate:best.candidate});expect(f.starts[0].candidate.headers).toEqual({Referer:'https://source.example.com/'});
});
it('يلغي بحث core البطيء ويمنع searchHit المتأخر',async()=>{
  const pendingSearch=deferred(),f=coreFixture({pendingSearch});
  await f.engine.searchStream({query:'عمل',content:'cinema',searchId:'cancelled'});await tick();expect(f.calls).toEqual(['owned-core']);await f.engine.cancelSearch({searchId:'cancelled'});pendingSearch.resolve([{url:'/owned',title:'متأخر'}]);await tick();
  expect(f.events.filter(e=>e.name==='searchHit')).toEqual([]);
});
it('discoverSubtitles يستخدم subtitleIdentity ومزود runtime في الخلفية دون منع الفيديو',async()=>{
  const pendingProvider=deferred(),f=coreFixture({pendingProvider});await f.engine.prepare({session:'subs',copies:[{sourceId:'owned-core',url:'/work/owned'}],episode:-1});await tick();
  const best=await f.engine.best({session:'subs'});
  expect(await f.engine.play({session:'subs',candidate:best.candidate,subtitleIdentity:{kind:'movie',externalIds:{imdb:'tt123'}}})).toEqual({started:true});
  pendingProvider.resolve([{url:'https://subs.example.com/arabic.srt',lang:'ara',label:'العربية'}]);await tick();await tick();
  expect(f.commands.some(c=>c.command==='subtitle-load')).toBe(false);
  expect(f.commands).toContainEqual(expect.objectContaining({session:'subs',command:'subtitle-register',value:expect.objectContaining({url:'https://subs.example.com/arabic.srt',lang:'ar'})}));
});
it('يبني هوية Kitsu الدقيقة لترجمة الأنمي قبل استعلام المزود دون إيقاف الفيديو',async()=>{
  const f=coreFixture(),queries=[];
  f.runtime.addons.sources.def=()=>({label:'مصدر أنمي',content:'anime'});
  f.runtime.addons.enrichAnimeIdentity=async identity=>({...identity,externalIds:{...identity.externalIds,kitsu:'901'}});
  f.runtime.addons.subtitleProviders=()=>[{key:'anime-provider',name:'مزود ترجمة أنمي',request(identity){queries.push(identity);return identity.externalIds?.kitsu?{type:'series',videoId:`kitsu:${identity.externalIds.kitsu}:${identity.episode}`,extra:{}}:null;},subtitles:async req=>[{url:'https://subs.example.com/re-zero.srt',lang:'ar'}]}];
  await f.engine.prepare({session:'anime-subs',copies:[{sourceId:'owned-core',url:'/anime'}],episode:1});await tick();
  const best=await f.engine.best({session:'anime-subs'});
  expect(await f.engine.play({session:'anime-subs',candidate:best.candidate,subtitleIdentity:{kind:'anime',episode:1,externalIds:{mal:'414'}}})).toEqual({started:true});
  await tick();await tick();
  expect(queries[0].externalIds.kitsu).toBe('901');
  expect(f.commands).toContainEqual(expect.objectContaining({command:'subtitle-register',value:expect.objectContaining({url:'https://subs.example.com/re-zero.srt',lang:'ar'})}));
});
it('نتيجة ترجمة من تشغيل سابق بنفس session لا تلتحق بالتشغيل الجديد',async()=>{
  const pendingProvider=deferred(),f=coreFixture({pendingProvider});await f.engine.prepare({session:'same',copies:[{sourceId:'owned-core',url:'/work/owned'}],episode:-1});await tick();
  const best=await f.engine.best({session:'same'});
  await f.engine.play({session:'same',candidate:best.candidate,subtitleIdentity:{kind:'movie',externalIds:{imdb:'tt123'}}});
  f.runtime.addons.subtitleProviders=()=>[];
  await f.engine.play({session:'same',candidate:best.candidate,subtitleIdentity:{kind:'movie',externalIds:{imdb:'tt456'}}});
  pendingProvider.resolve([{url:'https://subs.example.com/late.srt',lang:'ar'}]);await tick();await tick();
  expect(f.commands.some(c=>c.value?.url?.includes('late.srt'))).toBe(false);
});

it('episodes واجهة core تمر عبر مصدر السياسة نفسه',async()=>{
  const f=coreFixture();expect(await f.engine.episodes({anime:{sourceId:'owned-core',url:'/work/owned'}})).toEqual({episodes:[{url:'/episode/1',number:1}]});expect(f.calls).toEqual(['owned-core']);
});
it('تعطل مزود الترجمة لا يطلق playerError ولا يغلق مسار الفيديو',async()=>{
  const f=coreFixture();f.runtime.addons.subtitleProviders=()=>[{key:'failed-provider',subtitles:async()=>{throw new Error('provider offline');}}];
  await f.engine.prepare({session:'provider-failure',copies:[{sourceId:'owned-core',url:'/work/owned'}],episode:-1});await tick();const best=await f.engine.best({session:'provider-failure'});
  expect(await f.engine.play({session:'provider-failure',candidate:best.candidate,subtitleIdentity:{kind:'movie',externalIds:{imdb:'tt123'}}})).toEqual({started:true});await tick();
  expect(f.events.some(e=>e.name==='playerError')).toBe(false);expect((await f.engine.routes({session:'provider-failure'})).routes[0].state).toBe('READY');
});
it('cooling core لا يرسل طلب بحث ويصدر skipped واضحًا',async()=>{
  const f=coreFixture();f.runtime.addons.sources.cooling=()=>true;await f.engine.searchStream({searchId:'cooled',query:'عمل',content:'cinema'});await tick();expect(f.calls).toEqual([]);expect(f.events).toContainEqual(expect.objectContaining({name:'searchHit',searchId:'cooled',skipped:true,items:[]}));
});

it('مغادرة الغرفة قبل أول إطار تتيح مشاهدة الفيديو المختار فرديًا دون انتظار المضيف',async()=>{
 const f=fixture(),commands=[],listeners=new Map();f.bridge.playbackCommand=async command=>commands.push(command);
 const room={status:'live',info:{mode:'sync'},isHost:true,canControl:true,roster:[],clock:{serverNow:()=>Date.now()},timeline:{started:false,playing:false,pos:0,at:Date.now(),media:{key:'anime:owned#1'}},on:(name,fn)=>{listeners.set(name,fn);return()=>listeners.delete(name);},report(){},command(){}};
 await prepared(f);const best=await f.engine.best({session:'s'});
 try {await f.engine.play({session:'s',candidate:best.candidate,episode:1,together:{mediaPrefix:'anime:owned',session:{room,mode:'sync'},hub:{openPanel(){}}}});room.status='closed';listeners.get('connection')();f.emit({type:'playback/ready',session:'s'});expect(commands).toContainEqual({session:'s',command:'pause',value:false});}finally{await f.engine.closeSession({session:'s'});}
});

it('انقطاع الغرفة بعد التشغيل لا يوقف الفيديو أو يلغي مصادره',async()=>{
 const f=fixture(),listeners=new Map(),commands=[];f.bridge.playbackCommand=async args=>{commands.push(args);};
 const room={status:'live',info:{mode:'sync'},isHost:true,canControl:true,roster:[],clock:{serverNow:()=>Date.now()},timeline:{started:true,playing:true,pos:2000,at:Date.now(),media:{key:'anime:owned#1'}},on:(name,fn)=>{listeners.set(name,fn);return()=>listeners.delete(name);},report(){},command(){}};
 await prepared(f);const best=await f.engine.best({session:'s'});
 try{
   await f.engine.play({session:'s',candidate:best.candidate,episode:1,together:{mediaPrefix:'anime:owned',session:{room,mode:'sync'},hub:{openPanel(){}}}});
   f.emit({type:'playback/ready',session:'s',position:2000});
   room.status='closed';listeners.get('connection')();
   expect((await f.engine.playerState({session:'s'})).together).toBe(false);
   expect((await f.engine.routes({session:'s'})).routes.some(r=>r.state==='READY')).toBe(true);
   await f.engine.playerCommand({session:'s',command:'pause',value:true});
   expect(commands).toContainEqual({session:'s',command:'pause',value:true});
 }finally{await f.engine.closeSession({session:'s'});}
});

it('دعوة الأصدقاء أثناء تشغيل الحلقة تلحق الغرفة بالمصدر نفسه وتبدأ من موضع المضيف',async()=>{
  const f=fixture(),started=[],listeners=new Map();
  const room={status:'live',info:{mode:'sync'},isHost:true,canControl:true,roster:[],clock:{serverNow:()=>Date.now()},
    timeline:{media:{key:'anime:owned#1'},started:false,playing:false,pos:0,at:Date.now()},
    on(name,fn){const set=listeners.get(name)??new Set();set.add(fn);listeners.set(name,set);return()=>set.delete(fn);},
    report(){},command(op,args){started.push({op,args});}};
  const joined={room,mode:'sync'},hub={session:null,openPanel:vi.fn(),openInvite:vi.fn((media,{onStarted})=>{expect(media).toMatchObject({seriesRef:'anime:owned',episode:1});hub.session=joined;onStarted(joined);}),onChange:()=>()=>{}};
  await prepared(f);const best=await f.engine.best({session:'s'});
  try{
    await f.engine.play({session:'s',candidate:best.candidate,animeId:'owned',episode:1,title:'حلقة اختبار',roomHub:hub});
    f.emit({type:'playback/ready',session:'s'});
    f.emit({type:'playback/progress',session:'s',position:23000,duration:120000,paused:false});
    expect(f.engine.openPlayerRoom({session:'s'})).toBe(true);
    expect(hub.openInvite).toHaveBeenCalledOnce();
    expect(started).toEqual([{op:'play',args:{pos:23000}}]);
    expect(f.starts).toHaveLength(1);
    expect((await f.engine.playerState({session:'s'})).together).toBe(true);
    f.engine.openPlayerRoom({session:'s'});expect(hub.openPanel).toHaveBeenCalledOnce();
  }finally{await f.engine.closeSession({session:'s'});}
});

it('keeps room membership and local video timing while changing the chosen source',async()=>{
 const f=fixture();await prepared(f);const best=await f.engine.best({session:'s'});
 const room={status:'live',info:{mode:'sync'},isHost:true,canControl:true,roster:[],clock:{serverNow:()=>1000},timeline:{started:false,playing:false,pos:0,at:1000,media:{key:'anime:owned#1'}},on:()=>()=>{},report:vi.fn(),command:vi.fn()};
 const together={mediaPrefix:'anime:owned',session:{room,mode:'sync'},hub:{openPanel(){}}};
 try{
  await f.engine.play({session:'s',candidate:best.candidate,episode:1,together});
  f.emit({type:'playback/ready',session:'s'});f.engine.setVideoOffset({session:'s',ms:7500});
  await f.engine.switchSource({session:'s',candidate:best.candidate,position:1000});
  expect((await f.engine.playerState({session:'s'})).videoOffsetMs).toBe(7500);
  expect(f.starts[1].pause).toBe(true);expect(room.command).not.toHaveBeenCalled();
 }finally{await f.engine.closeSession({session:'s'});}
});
it('a failed room video keeps its source choices and room until the user leaves',async()=>{
 const f=fixture();await prepared(f);const best=await f.engine.best({session:'s'});
 const room={status:'live',info:{mode:'sync'},isHost:false,canControl:false,roster:[],clock:{serverNow:()=>1000},timeline:{started:false,playing:false,pos:0,at:1000,media:{key:'anime:owned#1'}},on:()=>()=>{},report:vi.fn(),command:vi.fn()};
 try{
  await f.engine.play({session:'s',candidate:best.candidate,episode:1,together:{mediaPrefix:'anime:owned',session:{room,mode:'sync'},hub:{openPanel(){}}}});
  f.emit({type:'playback/error',session:'s',message:'المصدر تعذر'});f.emit({type:'playback/closed',session:'s'});
  expect((await f.engine.playerState({session:'s'})).sources.length).toBeGreaterThan(0);
  expect(room.report).toHaveBeenCalledWith(expect.objectContaining({state:'failed'}));
 }finally{await f.engine.closeSession({session:'s'});}
});

it('navigates standalone episodes through existing source preparation and preserves progress context',async()=>{
 const f=fixture();await prepared(f);const choice=await f.engine.best({session:'s'});
 await f.engine.play({session:'s',candidate:choice.candidate,animeId:'tt123:2',episode:1,total:2,title:'مسلسل'});
 await expect(f.engine.changeEpisode({session:'s',episode:3})).rejects.toThrow();
 await expect(f.engine.changeEpisode({session:'s',episode:2})).rejects.toThrow('لا يوجد مصدر');
 expect((await f.engine.playerState({session:'s'})).total).toBe(2);
 await f.engine.closeSession({session:'s'});
});
it('blocks a local playback speed override inside a synchronized room',async()=>{
 const f=fixture();await prepared(f);const choice=await f.engine.best({session:'s'});
 const room={status:'live',info:{mode:'sync'},timeline:{started:false},roster:[],clock:{serverNow:Date.now},on:()=>()=>{},report(){}};
 await f.engine.play({session:'s',candidate:choice.candidate,episode:1,together:{mediaPrefix:'anime:1',session:{room},hub:{}}});
 await expect(f.engine.playerCommand({session:'s',command:'speed',value:1.5})).rejects.toThrow('السرعة');await f.engine.closeSession({session:'s'});
});

it('prepares and plays the next standalone episode without leaving its player session',async()=>{
 const f=fixture();f.source.episodes=async()=>[1,2].map(number=>({number,season:2,url:`tt123:2:${number}`,type:'series'}));
 await prepared(f);const choice=await f.engine.best({session:'s'});
 await f.engine.play({session:'s',candidate:choice.candidate,animeId:'tt123:2',episode:1,total:2,title:'مسلسل'});
 await f.engine.changeEpisode({session:'s',episode:2});expect(f.starts).toHaveLength(2);expect(f.starts[1].position).toBe(0);expect((await f.engine.playerState({session:'s'})).episode).toBe(2);expect(f.release()).toBe(0);await f.engine.closeSession({session:'s'});
});
it('episode selection in a room goes through the room load command, never starts a separate local episode',async()=>{
 const f=fixture(),command=vi.fn();await prepared(f);const choice=await f.engine.best({session:'s'});
 const room={status:'live',canControl:true,info:{mode:'sync'},timeline:{started:false,media:{key:'anime:1#1',kind:'anime'}},roster:[],clock:{serverNow:Date.now},on:()=>()=>{},report(){},command};
 await f.engine.play({session:'s',candidate:choice.candidate,episode:1,total:2,together:{mediaPrefix:'anime:1',session:{room},hub:{}}});
 await f.engine.changeEpisode({session:'s',episode:2});expect(command).toHaveBeenCalledWith('load',{media:{key:'anime:1#2',kind:'anime',label:'الحلقة 2'},pos:0});expect(f.starts).toHaveLength(1);room.canControl=false;await expect(f.engine.changeEpisode({session:'s',episode:2})).rejects.toThrow('المضيف');await f.engine.closeSession({session:'s'});
});

it('reapplies local subtitle appearance and speed after changing source',async()=>{
 const f=fixture(),commands=[];f.bridge.playbackCommand=async args=>commands.push(args);await prepared(f);const choice=await f.engine.best({session:'s'});
 await f.engine.play({session:'s',candidate:choice.candidate,episode:1});
 await f.engine.playerCommand({session:'s',command:'subtitle-size',value:46});await f.engine.playerCommand({session:'s',command:'speed',value:1.5});commands.length=0;
 await f.engine.switchSource({session:'s',candidate:choice.candidate,position:5000});f.emit({type:'playback/ready',session:'s'});await Promise.resolve();
 expect(commands).toContainEqual({session:'s',command:'subtitle-size',value:46});expect(commands).toContainEqual({session:'s',command:'speed',value:1.5});await f.engine.closeSession({session:'s'});
});
it('keeps failed standalone playback in the player so a 4K source can be retried without losing the episode',async()=>{
 const f=fixture();await prepared(f);const best=await f.engine.best({session:'s'});await f.engine.play({session:'s',candidate:best.candidate,episode:1,position:1800000});
 f.emit({type:'playback/progress',session:'s',position:1810000,duration:7200000});f.emit({type:'playback/error',session:'s',message:'لم يصل المقطع'});f.emit({type:'playback/closed',session:'s'});await Promise.resolve();
 expect((await f.engine.playerState({session:'s'})).position).toBe(1810000);expect(f.release()).toBe(0);
 await f.engine.retryPlayback({session:'s'});expect(f.starts.at(-1).position).toBe(1810000);await f.engine.closeSession({session:'s'});
});
it('يجهّز أفضل تورنت في الخلفية قبل الضغط على تشغيل، ولا يكرر التجهيز لنفس الملف', async () => {
  vi.useFakeTimers();
  try {
    const f = fixture(), prewarms = [];
    f.bridge.prewarmTorrent = async args => { prewarms.push(args); return { prewarmed: true }; };
    f.source.streams = async () => [
      {...f.stream, infoHash:'a'.repeat(40),title:'ميت\n👤 0 💾 40 GB'},
      {...f.stream, infoHash:'b'.repeat(40),title:'حي\n👤 500 💾 1.4 GB'},
    ];
    await prepared(f);
    await vi.advanceTimersByTimeAsync(1500);
    expect(prewarms).toHaveLength(1);
    expect(prewarms[0].candidate.infoHash).toBe('b'.repeat(40));
    await f.engine.extend({ session: 's', copies: [] });
    await vi.advanceTimersByTimeAsync(1500);
    expect(prewarms).toHaveLength(1);
    await f.engine.closeSession({session:'s'});
  } finally { vi.useRealTimers(); }
});

it('محرك التورنت يستيقظ مع طلب الإضافات، لا مع الضغط على التشغيل، ومصدر من غير الإضافات لا يوقظه', async () => {
  const f = fixture(); let woken = 0;
  f.bridge.warmTorrent = async () => { woken += 1; return { warm: true }; };
  await prepared(f);
  expect([woken, f.starts.length]).toEqual([1, 0]);
  await f.engine.extend({ session: 's', copies: [{ sourceId: 'mihon|site', id: 'x', title: 'x' }] });
  expect(woken).toBe(1);
  await f.engine.closeSession({ session: 's' });
});

it('التسخين الاحتياطي لا يتأجل ما دامت المرشحات تصل (مؤقته يُعدّ من أول مرشح جاهز)', async () => {
  vi.useFakeTimers();
  try {
    const f = fixture(), prewarms = [];
    f.bridge.prewarmTorrent = async args => { prewarms.push(args); return { prewarmed: true }; };
    // الإضافة تنشر مرشحًا كل 400ms على مدى 3.2 ث (أقصر من مهلة 1200ms): كان كل مرشح يعيد عدّ المهلة
    f.source.streams = async (_server, publish) => {
      for (let i = 0; i < 8; i++) {
        publish([{ ...f.stream, infoHash: String(i).repeat(40), title: `حي ${i}\n👤 ${500 - i} 💾 1.4 GB` }]);
        await new Promise(resolve => setTimeout(resolve, 400));
      }
      return [];
    };
    void f.engine.prepare({ session: 's', copies: [{ sourceId: 'addon|torrentio', id: 'tt123', requestedSeason: 2 }], episode: 1 });
    await vi.advanceTimersByTimeAsync(1600);
    expect(prewarms).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(2000);
    expect(prewarms).toHaveLength(1);
    await f.engine.closeSession({session:'s'});
  } finally { vi.useRealTimers(); }
});

it('تسخين ويندوز يتبع «المقترح» من الورقة ولا يعود لترتيب المحرك بعده', async () => {
  vi.useFakeTimers();
  try {
    const f = fixture(), prewarms = [];
    f.bridge.prewarmTorrent = async args => { prewarms.push(args); return { prewarmed: true }; };
    f.source.streams = async () => [
      {...f.stream, infoHash:'b'.repeat(40),title:'حي\n👤 500 💾 1.4 GB'},
      {...f.stream, infoHash:'c'.repeat(40),title:'عربي\n👤 60 💾 1.0 GB'},
    ];
    await prepared(f);
    const { routes } = await f.engine.routes({ session: 's' });
    const arabic = routes.find(r => /عربي/.test(r.label));
    // الورقة تعلن مقترحها قبل أن يسخّن المحرك ترتيبه: يُسخَّن هو وحده
    expect(f.engine.warm({ session: 's', route: arabic.id })).toEqual({ warming: true });
    await vi.advanceTimersByTimeAsync(1500);
    expect(prewarms.map(p => p.candidate.infoHash)).toEqual(['c'.repeat(40)]);
    // نفس المقترح مرة ثانية: لا تكرار
    f.engine.warm({ session: 's', route: arabic.id });
    expect(prewarms).toHaveLength(1);
    await f.engine.closeSession({session:'s'});
  } finally { vi.useRealTimers(); }
});

it('«رشّح الحلقة لصديق» من مشغّل ويندوز يمر بصندوق صادر كالـAPK، ويسحبه صاحب الحساب وحده مرة واحدة', async () => {
  const f = fixture();
  await prepared(f);
  const best = await f.engine.best({ session: 's' });
  await f.engine.play({ session: 's', candidate: best.candidate, animeId: '52991', title: 'Frieren', poster: 'https://img/p.jpg', presenceUserId: 'me', friends: [{ userId: 'u2', displayName: 'سارة' }, { displayName: 'بلا معرف' }] });
  const info = await f.engine.playerState({ session: 's' });
  expect(info.canRecommend).toBe(true);
  expect(info.friends).toEqual([{ userId: 'u2', displayName: 'سارة' }]);
  const pinged = vi.fn(); f.engine.addListener('outbox', pinged);
  expect(f.engine.queueRecommendation({ session: 's', toId: 'u2' })).toBe(true);
  expect(pinged).toHaveBeenCalledTimes(1);
  expect((await f.engine.outbox({ userId: 'other' })).items).toEqual([]);
  const { items } = await f.engine.outbox({ userId: 'me' });
  expect(items).toMatchObject([{ type: 'episode', animeId: '52991', title: 'Frieren', episode: 1, toId: 'u2', userId: 'me' }]);
  expect((await f.engine.outbox({ userId: 'me' })).items).toEqual([]);
  await f.engine.closeSession({ session: 's' });
});

describe('الحلقة التالية في ويندوز', () => {
  /** مصدران: مصدر التشغيل سريع، والثاني لا يرد أبدًا للحلقة 2. */
  function series({ warmed = true } = {}) {
    const f = fixture(), warm = [], asked = [], order = [];
    const stream = (n) => ({ ...f.stream, infoHash: String(n).repeat(40) });
    const make = (id) => ({
      episodes: async () => [1, 2, 3].map((number) => ({ number, url: `${id}:${number}`, type: 'series' })),
      servers: async (ep) => { asked.push(`${id}:${ep.number}`); order.push(`ask:${ep.number}`); if (id === 'slow' && ep.number > 1) return new Promise(() => {}); return [{ name: id, url: ep.url, n: ep.number }]; },
      streams: async (server) => [stream(server.n)],
    });
    const sources = { fast: make('fast'), slow: make('slow') };
    const addons = { ready: Promise.resolve(), registry: { snapshot: () => ({ release() {} }), list: () => [] }, sources: { source: (id) => sources[id], def: (id) => ({ label: id }), list: () => [] } };
    let event;
    const starts = [];
    const bridge = { ...f.bridge, startPlayback: async (a) => { starts.push(a); order.push('start'); return { started: true }; }, stopPlayback: async () => { order.push('stop'); }, playbackCommand: async () => {}, onEvent: (fn) => { event = fn; return () => {}; }, prewarmTorrent: async (a) => { warm.push(a); return { prewarmed: warmed }; } };
    const engine = createDesktopEngine({ bridge, getRuntime: () => ({ addons, ready: Promise.resolve() }) });
    return { engine, starts, warm, asked, order, emit: (e) => event(e) };
  }
  async function playing(f, copies) {
    const done = new Promise((resolve) => f.engine.addListener('prepared', resolve));
    await f.engine.prepare({ session: 's', copies: copies.map((sourceId) => ({ sourceId, id: 'w' })), episode: 1 });
    await done;
    const routes = (await f.engine.routes({ session: 's' })).routes;
    await f.engine.play({ session: 's', candidate: routes.find((r) => r.sourceId === 'fast').id, title: 'عمل' });
    f.emit({ type: 'playback/ready', session: 's' });
  }
  const at = (f, left) => f.emit({ type: 'playback/progress', session: 's', position: 1_400_000 - left, duration: 1_400_000 });

  it('قبل النهاية بثلاث دقائق تُجهَّز وتُسخَّن بصمت، ولا شيء قبلها', async () => {
    const f = series(), shown = [];
    await playing(f, ['fast']);
    for (const name of ['route', 'prepared', 'sessionClosed']) f.engine.addListener(name, (e) => shown.push(e.session));
    f.warm.length = 0;
    at(f, 600_000);
    await new Promise((r) => setTimeout(r, 30));
    expect(f.asked).toEqual(['fast:1']);
    at(f, 170_000);
    await vi.waitFor(() => expect(f.asked).toEqual(['fast:1', 'fast:2']));
    await new Promise((r) => setTimeout(r, 20));
    at(f, 169_000); at(f, 168_000);
    await vi.waitFor(() => expect(f.warm).toHaveLength(1));
    expect(f.warm[0]).toMatchObject({ role: 'next', candidate: { infoHash: '2'.repeat(40) } });
    expect(shown).toEqual([]);
    expect(f.starts).toHaveLength(1);
    await f.engine.closeSession({ session: 's' });
  });

  it('الانتقال يشغّل ما جُهّز بلا سؤال المصدر من جديد', async () => {
    const f = series();
    await playing(f, ['fast']);
    at(f, 100_000);
    await vi.waitFor(() => expect(f.asked).toContain('fast:2'));
    await new Promise((r) => setTimeout(r, 20));
    f.order.length = 0;
    await f.engine.changeEpisode({ session: 's', episode: 2 });
    expect(f.order).toEqual(['stop', 'start']);
    expect(f.starts[1]).toMatchObject({ position: 0, candidate: { infoHash: '2'.repeat(40) } });
    await f.engine.closeSession({ session: 's' });
  });

  it('مصدر لا يرد لا يؤخر الحلقة: مصدر الحلقة الحالية يكفي', async () => {
    const f = series();
    await playing(f, ['slow', 'fast']);
    const moved = f.engine.changeEpisode({ session: 's', episode: 2 });
    await Promise.race([moved, new Promise((_, reject) => setTimeout(() => reject(new Error('انتظر المصدر المعلّق')), 2000))]);
    expect(f.starts[1].candidate.infoHash).toBe('2'.repeat(40));
    await f.engine.closeSession({ session: 's' });
  });

  it('إغلاق المشغّل يلغي تجهيز التالية', async () => {
    const f = series();
    await playing(f, ['fast']);
    at(f, 100_000);
    await f.engine.closeSession({ session: 's' });
    f.warm.length = 0;
    at(f, 50_000);
    await new Promise((r) => setTimeout(r, 30));
    expect(f.warm).toEqual([]);
  });
});
// قراءة الكود (31 ديسمبر 2026): على ويندوز لم تُعلَّم حلقة «شوهدت» ولا مرة، لأن النسبة لم تكن تُرسل
it('يرسل كم شوهد فعلًا: ما مشى به الفيديو من حيث استأنف، والقفز لا يُحسب', async () => {
  const f = fixture(), seen = [];
  await prepared(f); const best = await f.engine.best({ session: 's' });
  f.engine.addListener('playback', (e) => seen.push(e));
  await f.engine.play({ session: 's', candidate: best.candidate, position: 100_000 });
  const at = (position) => f.emit({ type: 'playback/progress', session: 's', position, duration: 1_000_000 });
  for (let p = 100_000; p <= 200_000; p += 10_000) at(p);
  expect(seen.at(-1).watchedRatio).toBeCloseTo(0.2);
  at(900_000); // قفز إلى النهاية
  expect(seen.at(-1).watchedRatio).toBeCloseTo(0.2);
  for (let p = 210_000; p <= 810_000; p += 10_000) at(p);
  expect(seen.at(-1).watchedRatio).toBeGreaterThanOrEqual(0.79);
  await f.engine.closeSession({ session: 's' });
  expect(seen.at(-1)).toMatchObject({ final: true });
  expect(seen.at(-1).watchedRatio).toBeGreaterThanOrEqual(0.79);
});
