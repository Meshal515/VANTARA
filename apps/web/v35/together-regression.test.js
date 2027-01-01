import { afterEach, expect, it, vi } from 'vitest';
import { parseHTML } from 'linkedom';
import { createTogether, readerBridge } from './together.js';
import { targetAt } from '../lib/together/sync.js';
const roomOf = () => {
  const listeners = new Map();
  const room = { timeline: { media: { key: 'manga:solo#1', kind: 'manga' }, started: true, playing: true, pos: 4.25, at: 0, seq: 1 }, info: {mode:'sync'}, isHost:false, canControl:false, me:'guest', roster:[], clock:{serverNow:()=>10000}, report:vi.fn(), command:vi.fn(), close:vi.fn(),
    on(e, fn) { const set = listeners.get(e) ?? new Set(); set.add(fn); listeners.set(e, set); return () => set.delete(fn); },
    emit(e, data) { for (const fn of listeners.get(e) ?? []) fn(data); } };
  return room;
};
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });
it('retains the browser room when handing it to the web player', () => {
  vi.stubGlobal('Capacitor', undefined); const room = roomOf();
  const hub = createTogether({ sync:{}, baseUrl:()=> 'https://sync.test', joinRoomImpl:()=>room, openMedia:vi.fn(), toast:vi.fn() });
  hub.joinByCode('ABCDEF', {media_json:JSON.stringify({seriesRef:'anime:42',kind:'anime'}),mode:'sync'});
  const args = hub.handOff('anime:42'); expect(room.close).not.toHaveBeenCalled(); expect(args.session).toBe(hub.session); expect(args.hub).toBe(hub); hub.leave();
});
it('still closes the web connection before handing ownership to Android', () => {
  vi.stubGlobal('Capacitor', {isNativePlatform:()=>true}); const room=roomOf();
  const hub=createTogether({sync:{},baseUrl:()=> 'https://sync.test',joinRoomImpl:()=>room,openMedia:vi.fn(),toast:vi.fn()});
  hub.joinByCode('ABCDEF',{media_json:JSON.stringify({seriesRef:'anime:42'}),mode:'sync'});
  expect(hub.handOff('anime:42').code).toBe('ABCDEF'); expect(room.close).toHaveBeenCalledOnce(); expect(hub.session).toBeNull();
});
it('keeps launch routing metadata when the server sends its minimal timeline media', () => {
  const room = roomOf();
  const hub = createTogether({sync:{},baseUrl:()=> 'https://sync.test',joinRoomImpl:()=>room,openMedia:vi.fn(),toast:vi.fn()});
  hub.joinByCode('ABCDEF',{media_json:JSON.stringify({seriesRef:'anime:42',kind:'anime',key:'anime:42#1'}),mode:'sync'});
  room.emit('state',{state:{media:{key:'anime:42#2',kind:'anime',label:'episode 2'}}});
  expect(hub.session.media.seriesRef).toBe('anime:42');
  expect(hub.handOff('anime:42')?.session).toBe(hub.session);
  hub.leave();
});
it('follows within a page, rejects older updates and catches up after separate mode', () => {
  const room=roomOf(), onFollow=vi.fn(); const bridge=readerBridge({room,mode:'sync'},{seriesRef:'solo',onFollow});
  expect(bridge.initial()).toEqual({chapter:1,index:4.25});
  room.emit('state',{state:{...room.timeline,pos:4.75,seq:2,at:5000},by:'host'}); expect(onFollow).toHaveBeenLastCalledWith({chapter:1,index:4.75,at:5000}); // وقت الخادم يصل للضيف للاستكمال السلس
  room.emit('state',{state:{...room.timeline,pos:4.1,seq:1},by:'host'}); expect(onFollow).toHaveBeenCalledTimes(1);
  room.info.mode='free'; room.emit('state',{state:{...room.timeline,pos:6.2,seq:3},by:'host'}); expect(onFollow).toHaveBeenCalledTimes(1);
  room.timeline={...room.timeline,pos:6.2,seq:3}; room.info.mode='sync'; room.emit('room',room.info); expect(onFollow).toHaveBeenLastCalledWith(expect.objectContaining({chapter:1,index:6.2})); bridge.destroy();
});
it('sends continuous scroll while the host keeps moving instead of debouncing indefinitely', () => {
  vi.useFakeTimers(); const room=roomOf(); room.isHost=room.canControl=true;
  const bridge=readerBridge({room,mode:'sync'},{seriesRef:'solo',onFollow:vi.fn()});
  for(let i=0;i<20;i++) { bridge.page({chapter:1,index:4+i/100,pages:50}); vi.advanceTimersByTime(40); }
  expect(room.command.mock.calls.length).toBeGreaterThan(3); vi.advanceTimersByTime(120);
  expect(room.command).toHaveBeenLastCalledWith('seek',{pos:4.19}); bridge.destroy();
});
it('after a silent reconnect the host re-sends the position it scrolled to while offline', () => {
  vi.useFakeTimers(); const room=roomOf(); room.isHost=room.canControl=true;
  const bridge=readerBridge({room,mode:'sync'},{seriesRef:'solo',onFollow:vi.fn()});
  bridge.page({chapter:1,index:4.25,pages:50}); vi.advanceTimersByTime(100);
  // الاتصال ميت: المضيف يمرّر والأوامر تضيع، والخادم ما زال على 4.25
  for(let i=1;i<=10;i++){ bridge.page({chapter:1,index:4.25+i/10,pages:50}); vi.advanceTimersByTime(100); }
  room.command.mockClear();
  room.emit('welcome',{state:room.timeline}); vi.advanceTimersByTime(1);
  expect(room.command).toHaveBeenCalledWith('seek',{pos:5.25});
  // لا إرسال مكرر إن كان الخادم على موضع المضيف نفسه
  room.command.mockClear(); room.timeline={...room.timeline,pos:5.25};
  room.emit('welcome',{state:room.timeline}); vi.advanceTimersByTime(1);
  expect(room.command).not.toHaveBeenCalled(); bridge.destroy();
});
it('a reading position never advances as video milliseconds', () => {
  const room=roomOf(); expect(targetAt(room.timeline,10000)).toBe(4.25);
});
it('renders profile avatars and +N only, and updates overflow when people leave', () => {
  const { document } = parseHTML('<html><body><button id="strip"></button></body></html>');
  vi.stubGlobal('document', document);
  const room = roomOf(); room.status = 'live';
  room.roster = Array.from({length:8}, (_,i) => ({userId:`u${i}`,name:`Person ${i}`,avatarKey:`face-${i}`,joinedAt:i,host:i===0,state:'ready'}));
  const hub = createTogether({sync:{},baseUrl:()=> 'https://sync.test',joinRoomImpl:()=>room,openMedia:vi.fn(),avatarNode:p=> {
    const img=document.createElement('img'); img.src=`/avatars/${p.avatarKey}.png`; img.alt=p.displayName; return img;
  }});
  hub.joinByCode('ABCDEF',{media_json:JSON.stringify({seriesRef:'anime:42',kind:'anime'}),mode:'sync'});
  const strip=document.querySelector('#strip'); hub.mountStrip(strip);
  expect([...strip.querySelectorAll('img')].map(n=>n.getAttribute('src'))).toEqual(['/avatars/face-0.png','/avatars/face-1.png','/avatars/face-2.png']);
  expect(strip.textContent).toBe('+5');
  expect(strip.getAttribute('aria-label')).toContain('8');
  expect(strip.querySelector('.tg-connection')).toBeNull();
  room.roster=room.roster.slice(0,7); room.emit('roster',room.roster); expect(strip.textContent).toBe('+4');
  room.roster=room.roster.slice(0,3); room.emit('roster',room.roster); expect(strip.querySelectorAll('img')).toHaveLength(3); expect(strip.textContent).toBe('');
  room.roster=room.roster.slice(0,2); room.emit('roster',room.roster); expect(strip.querySelectorAll('img')).toHaveLength(2); expect(strip.querySelector('.tg-more')).toBeNull();
  hub.leave();
});
it('never follows unrelated media or non-finite anchors',()=>{
  const room=roomOf(),onFollow=vi.fn();const bridge=readerBridge({room,mode:'sync'},{seriesRef:'solo',onFollow});
  for(const update of [{media:{key:'anime:other#1',kind:'anime'},pos:40000,seq:2},{media:{key:'manga:solo#bad',kind:'manga'},pos:3,seq:3},{pos:NaN,seq:4}])room.emit('state',{state:{...room.timeline,...update},by:'host'});
  expect(onFollow).not.toHaveBeenCalled();bridge.destroy();
});
it('cancels pending room startup when a reader is closed before welcome callback',()=>{
  vi.useFakeTimers();const room=roomOf();room.isHost=true;room.timeline.started=false;
  const bridge=readerBridge({room,mode:'sync'},{seriesRef:'solo',onFollow:vi.fn()});bridge.page({chapter:1,index:0,pages:10});room.command.mockClear();
  room.emit('welcome',{state:room.timeline});bridge.destroy();vi.runAllTimers();expect(room.command).not.toHaveBeenCalled();
});

it('a repeated room notification while watching opens the panel without navigating the player away',()=>{
  const {document}=parseHTML('<html class="pwa-playing"><body><div id="player"></div></body></html>');
  vi.stubGlobal('document',document);
  const openMedia=vi.fn(),openSheet=vi.fn(),room=roomOf();
  const hub=createTogether({sync:{},baseUrl:()=> 'https://sync.test',joinRoomImpl:()=>room,openMedia,openSheet,toast:vi.fn()});
  const row={media_json:JSON.stringify({seriesRef:'anime:42',kind:'anime',episode:1,key:'anime:42#1'}),mode:'sync'};
  hub.joinByCode('ABCDEF',row);expect(openMedia).toHaveBeenCalledTimes(1);
  hub.joinByCode('ABCDEF',row);
  expect(openMedia).toHaveBeenCalledTimes(1);
  expect(openSheet).toHaveBeenCalledTimes(1);
  hub.leave();
});
it('hands Android the room screen art and the invitees with their pictures', async () => {
  vi.stubGlobal('Capacitor', {isNativePlatform:()=>true}); const room=roomOf();
  room.info = { mode: 'sync', invited: ['u2', 'u3'] };
  const friends = () => [{ userId: 'u2', displayName: 'دحمي', avatarKey: '/avatars/d7m.webp' }];
  const resolveArtImpl = async (m) => ({ banner: 'https://img/5.jpg', logo: 'https://logo.png', title: m.title, episodeTitle: 'Ep' });
  const hub=createTogether({sync:{},baseUrl:()=> 'https://sync.test',joinRoomImpl:()=>room,openMedia:vi.fn(),toast:vi.fn(),friends,resolveArtImpl});
  hub.joinByCode('ABCDEF',{media_json:JSON.stringify({seriesRef:'anime:42',kind:'anime',title:'Frieren',episode:5,rating:8.7,duration:'43 دقيقة'}),mode:'sync'});
  await Promise.resolve(); await Promise.resolve();
  const cfg = hub.handOff('anime:42');
  expect(cfg).toMatchObject({ kindText: 'أنمي', title: 'Frieren', banner: 'https://img/5.jpg', logo: 'https://logo.png', episodeTitle: 'Ep' });
  // تقييم الحلقة ومدتها نصان للمشغّل الأصلي (String في TogetherLaunch)، والتقييم برقم عشري واحد
  expect(cfg).toMatchObject({ rating: '8.7', duration: '43 دقيقة' });
  expect(cfg.invitees).toEqual([{ userId: 'u2', displayName: 'دحمي', avatarKey: '/avatars/d7m.webp' }, { userId: 'u3', displayName: 'صديق', avatarKey: null }]);
});

it('hands Android the verified pending friend avatar before profile sync and preserves custom photos', () => {
  vi.stubGlobal('Capacitor', { isNativePlatform: () => true });
  const mansourId = '9e4b51d9-4ca0-4da2-9b1f-2205e67134ed';
  for (const friends of [[], [{ userId: mansourId, displayName: 'منصور الجديد', avatarKey: 'https://example.com/mansour-custom.webp' }]]) {
    const room = roomOf();
    room.info = { mode: 'sync', invited: [mansourId, 'unknown'] };
    const hub = createTogether({ sync: {}, baseUrl: () => 'https://sync.test', joinRoomImpl: () => room, openMedia: vi.fn(), friends: () => friends });
    hub.joinByCode('ABCDEF', { media_json: JSON.stringify({ seriesRef: 'anime:42', kind: 'anime' }), mode: 'sync' });
    expect(hub.person(mansourId)).toEqual(friends[0] ?? { userId: mansourId, displayName: 'Man', avatarKey: '/avatars/man.webp' });
    expect(hub.handOff('anime:42').invitees).toEqual([
      friends[0] ?? { userId: mansourId, displayName: 'Man', avatarKey: '/avatars/man.webp' },
      { userId: 'unknown', displayName: 'صديق', avatarKey: null },
    ]);
  }
});

it('retains selected invitee photos during native handoff before WebSocket welcome', async () => {
  const {document}=parseHTML('<html><body><div id="sheet"></div></body></html>');
  vi.stubGlobal('document',document);
  vi.stubGlobal('Capacitor',{isNativePlatform:()=>true});
  const room=roomOf(); room.info=null;
  const person={userId:'9e4b51d9-4ca0-4da2-9b1f-2205e67134ed',displayName:'منصور',avatarKey:'/avatars/man.webp'};
  let cfg;
  const hub=createTogether({sync:{enqueue:vi.fn()},baseUrl:()=> 'https://sync.test',joinRoomImpl:()=>room,createRoomImpl:async()=> 'ABCDEF',friends:()=>[person],avatarNode:()=>document.createElement('span'),toast:vi.fn(),openSheet:build=>build(document.getElementById('sheet')),closeSheet:vi.fn()});
  hub.openInvite({seriesRef:'anime:42',kind:'anime',label:'episode 1'},{onStarted:()=>{cfg=hub.handOff('anime:42');}});
  document.querySelector('[data-user]').click();
  await document.querySelector('.tg-send').onclick();
  expect(cfg.invitees).toEqual([person]);
});

it('Windows invitation opens the room first and waits for choosing a source before navigating',async()=>{
 const room=roomOf(),openMedia=vi.fn(),presentRoom=vi.fn();
 vi.stubGlobal('VantaraDesktop',{platform:'windows',requestResource(){},startPlayback(){},onEvent(){}});
 vi.stubGlobal('VantaraDesktopBridges',{AnimeEngine:{presentRoom}});
 const hub=createTogether({sync:{},baseUrl:()=> 'https://sync.test',joinRoomImpl:()=>room,openMedia,toast:vi.fn()});
 const media={seriesRef:'anime:42',kind:'anime',episode:1,key:'anime:42#1'};
 await hub.joinByCode('ABCDEF',{media_json:JSON.stringify(media),mode:'sync'});
 expect(presentRoom).toHaveBeenCalledOnce();expect(openMedia).not.toHaveBeenCalled();
 presentRoom.mock.calls[0][0].chooseServer();
 expect(openMedia).toHaveBeenCalledWith(media,hub.session);expect(room.close).not.toHaveBeenCalled();hub.leave();
});

it('Windows: إنشاء الغرفة من صفحة العمل يفتح شاشة الغرفة قبل السيرفر، والدعوة من داخل المشغّل تُربط به كما هو',async()=>{
 const {document}=parseHTML('<html><body><div id="sheet"></div></body></html>');
 vi.stubGlobal('document',document);
 const presentRoom=vi.fn(),openMedia=vi.fn();
 vi.stubGlobal('VantaraDesktop',{platform:'windows',requestResource(){},startPlayback(){},onEvent(){}});
 vi.stubGlobal('VantaraDesktopBridges',{AnimeEngine:{presentRoom}});
 const make=()=>createTogether({sync:{enqueue:vi.fn()},baseUrl:()=> 'https://sync.test',joinRoomImpl:()=>roomOf(),createRoomImpl:async()=> 'ABCDEF',friends:()=>[{userId:'u2',displayName:'دحمي'}],avatarNode:()=>document.createElement('span'),toast:vi.fn(),openSheet:build=>build(document.getElementById('sheet')),closeSheet:vi.fn(),openMedia});
 const media={seriesRef:'anime:42',kind:'anime',episode:1,key:'anime:42#1'};
 // من صفحة العمل: onStarted (ورقة السيرفرات) لا يُنادى، والغرفة تظهر أولًا
 const work=make(),pageStarted=vi.fn();
 work.openInvite(media,{onStarted:pageStarted});
 document.querySelector('[data-user]').click();await document.querySelector('.tg-send').onclick();
 expect(presentRoom).toHaveBeenCalledOnce();expect(pageStarted).not.toHaveBeenCalled();expect(openMedia).not.toHaveBeenCalled();
 work.leave();
 // من داخل مشغّل يعمل: يُربط به (roomFirst:false) بلا شاشة غرفة قبل السيرفر
 document.getElementById('sheet').replaceChildren();presentRoom.mockClear();
 const player=make(),bind=vi.fn();
 player.openInvite(media,{roomFirst:false,onStarted:bind});
 document.querySelector('[data-user]').click();await document.querySelector('.tg-send').onclick();
 expect(bind).toHaveBeenCalledOnce();expect(presentRoom).not.toHaveBeenCalled();
 player.leave();
});
it('المضيف ينقل الغرفة لموسم آخر: مرجع العمل يتبعه، وحدث الجوال يفتح غرفة الموسم الجديد بنفس الرمز', () => {
  vi.stubGlobal('Capacitor', undefined); const room = roomOf(); const openMedia = vi.fn();
  const hub = createTogether({ sync:{}, baseUrl:()=> 'https://sync.test', joinRoomImpl:()=>room, openMedia, toast:vi.fn() });
  hub.joinByCode('ABCDEF', {media_json:JSON.stringify({seriesRef:'anime:16498',kind:'anime',key:'anime:16498#3'}),mode:'sync'});
  room.emit('state', {state:{media:{key:'anime:20958#1',kind:'anime',label:'Attack on Titan Season 2 — الحلقة 1'}}});
  expect(hub.session.media.seriesRef).toBe('anime:20958');
  expect(hub.session.media.title).toBe('Attack on Titan Season 2');
  expect(hub.handOff('anime:20958')).not.toBeNull();
  openMedia.mockClear();
  expect(hub.switchWork('ABCDEF', 'anime:99147#1', 'Attack on Titan Season 3 — الحلقة 1', 'sync')).toBe(true);
  expect(openMedia).toHaveBeenCalledOnce();
  expect(openMedia.mock.calls[0][0]).toMatchObject({ kind:'anime', seriesRef:'anime:99147', episode:1, title:'Attack on Titan Season 3' });
  expect(hub.session.code).toBe('ABCDEF');
  hub.leave();
});

it('جلسة ألغاها الخادم (4007) تُخرج من الغرفة وتقول السبب، لا غرفة ميتة صامتة', () => {
  const room = roomOf(); const toast = vi.fn();
  const hub = createTogether({ sync: {}, baseUrl: () => 'https://sync.test', joinRoomImpl: () => room, openMedia: vi.fn(), toast });
  hub.joinByCode('ABCDEF', { media_json: JSON.stringify({ seriesRef: 'anime:42', kind: 'anime' }), mode: 'sync' });
  room.emit('connection', 'revoked');
  expect(hub.session).toBeNull();
  expect(toast).toHaveBeenCalledWith(expect.stringContaining('انتهت جلستك'));
});
it('صديقان باسم واحد: دخول أحدهما لا يبتلع خروج الآخر', () => {
  vi.useFakeTimers(); vi.stubGlobal('document', undefined);
  const room = roomOf(); room.roster = []; const toast = vi.fn();
  const hub = createTogether({ sync: {}, baseUrl: () => 'https://sync.test', joinRoomImpl: () => room, openMedia: vi.fn(), toast });
  hub.joinByCode('ABCDEF', { media_json: JSON.stringify({ seriesRef: 'anime:42', kind: 'anime' }), mode: 'sync' });
  room.emit('left', { userId: 'a', name: 'محمد' }); room.emit('joined', { userId: 'b', name: 'محمد' });
  vi.advanceTimersByTime(9000);
  expect(toast.mock.calls.map(([x]) => x)).toEqual(['محمد دخل', 'خرج محمد']);
  hub.leave();
});
it('المضيف يبدأ الغرفة بأمر واحد مهما مرّر قبل وصول الرد', () => {
  vi.useFakeTimers();
  const room = roomOf(); room.isHost = true; room.me = 'host'; room.timeline = { ...room.timeline, started: false };
  const bridge = readerBridge({ room, mode: 'sync' }, { seriesRef: 'solo', onFollow: vi.fn() });
  for (let i = 0; i < 30; i++) { bridge.page({ chapter: 1, index: i / 10, pages: 50 }); vi.advanceTimersByTime(16); }
  expect(room.command.mock.calls.filter(([op]) => op === 'play')).toHaveLength(1);
  bridge.destroy();
});
it('فصل عند المضيف ليس عندك: تنبيه واحد لا سيل مع كل تمريرة', async () => {
  const { createReaderTogether } = await import('./reader/together.js');
  const room = roomOf(); const toast = vi.fn();
  const strip = {};
  const ctx = { q: () => strip, hub: { mountStrip: () => () => {} }, ref: 'solo', sequence: [], toast, enterSegment() {}, openChapter() {}, jumpTo() {}, settings: {}, tg: null };
  createReaderTogether(ctx).attachTogether({ room, mode: 'sync', media: { kind: 'manga', seriesRef: 'solo' } });
  for (let seq = 2; seq < 30; seq++) room.emit('state', { state: { seq, pos: seq, media: { kind: 'manga', key: 'manga:solo#77' } }, by: 'host' });
  expect(toast).toHaveBeenCalledTimes(1);
  ctx.tg.destroy();
});
it('the host who opens a room mid-page and does not scroll is shown as reading, not as still preparing', () => {
  vi.useFakeTimers(); const room=roomOf(); room.isHost=room.canControl=true;
  // التقرير الأول يسبق فتح الاتصال فيضيع (send = false): كان المضيف يبقى «جاري تجهيز الفصل» عند أصدقائه حتى يمرّر
  const seen=[]; let open=false; room.report=vi.fn(r=>{ if(open) seen.push(r); return open; });
  const bridge=readerBridge({room,mode:'sync'},{seriesRef:'solo',onFollow:vi.fn()});
  bridge.page({chapter:1,index:4.25,pages:50}); expect(seen).toEqual([]);
  open=true; room.emit('welcome',{state:room.timeline}); vi.advanceTimersByTime(1);
  expect(seen).toEqual([expect.objectContaining({pos:4.25,state:'playing',mediaKey:'manga:solo#1'})]);
  // وما أُبلغ به آخر مرة هو ما يُعاد بعد انقطاع: فصل تعذّر لا يرجع «يقرأ»
  bridge.failed('src'); seen.length=0; room.emit('welcome',{state:room.timeline}); vi.advanceTimersByTime(1);
  expect(seen).toEqual([expect.objectContaining({state:'failed'})]); bridge.destroy();
});
it('two friends entering together get one line each, not one on top of the other', () => {
  vi.useFakeTimers(); const { document } = parseHTML('<html><body></body></html>');
  vi.stubGlobal('document', document); vi.stubGlobal('requestAnimationFrame', (f) => f());
  const room=roomOf(); const hub=createTogether({sync:{},baseUrl:()=> 'https://sync.test',joinRoomImpl:()=>room,openMedia:vi.fn(),toast:vi.fn(),avatarNode:()=>document.createElement('img')});
  hub.joinByCode('ABCDEF',{media_json:JSON.stringify({seriesRef:'solo',kind:'manga',key:'manga:solo#1'}),mode:'sync'});
  const lines=()=>[...document.querySelectorAll('.tg-pop')].map(n=>[n.textContent,n.style.getPropertyValue('--tg-line')||'0']);
  room.emit('joined',{userId:'a',name:'سلطان'}); vi.advanceTimersByTime(900); room.emit('joined',{userId:'b',name:'خالد'});
  expect(lines()).toEqual([['سلطان دخل','0'],['خالد دخل','1']]);
  // الأول يختفي فيُستعمل سطره للتالي
  vi.advanceTimersByTime(2000); room.emit('joined',{userId:'c',name:'فهد'});
  expect(lines()).toEqual([['خالد دخل','1'],['فهد دخل','0']]); hub.leave();
});
const RAW = 'eu.kanade.tachiyomi.extension.ar.mangaswat#7657007209499352344';
it('friends read the name of the source I read from, never its internal id', async () => {
  const { createReaderTogether } = await import('./reader/together.js'); const page = vi.fn();
  const section = createReaderTogether({ settings: { mode: 'paged' }, scroll: { getBoundingClientRect: () => ({ top: 0 }) }, tg: { page } });
  const say = (row) => { section.tgPage({ row: { number: 1, chapter: { name: 'الفصل 1' }, ...row }, slots: [1, 2] }, 0); return page.mock.calls.at(-1)[0].source; };
  expect(say({ sourceId: RAW, label: 'مانجا سوات' })).toBe('مانجا سوات');
  expect(say({ sourceId: RAW })).not.toMatch(/eu\.|#|\d{6}/); expect(say({})).toBeNull();
});
it('a friend on an older build who sends the id is still shown by name; video server names stay as they are', async () => {
  const { sourceName } = await import('./together.js');
  expect(sourceName(RAW)).not.toMatch(/eu\.|#|\d{6}/); expect(sourceName('KWM')).toBe('KWM'); expect(sourceName(null)).toBeNull();
});
