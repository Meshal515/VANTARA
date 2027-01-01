import { loadSkipTimes, activeSegment, skipStatusText } from '../lib/skip-times.js';
import { glyph } from '../v35/icons.js';
import { createServerSheet } from '../v35/server-sheet.js';
import { createDesktopLobby, openDesktopRoomEntry } from './lobby.js';
import { pendingInvitees } from '../lib/together/lobby.js';
import { resolveArt } from '../lib/together/art.js';
import { createOverlayLink } from './overlay-link.js';
import { DUR, EASE, reduced, run } from '../v35/motion-system.js';
const safeMessage=value=>String(value??'تعذر إكمال الطلب').replace(/(?:https?:\/\/|stremio:\/\/)[^\s]+/gi,'[رابط الخدمة]');
const clock=ms=>{const s=Math.max(0,Math.floor((ms??0)/1000));return `${Math.floor(s/3600)?`${Math.floor(s/3600)}:`:''}${String(Math.floor(s/60)%60).padStart(2,'0')}:${String(s%60).padStart(2,'0')}`;};
/** Real native video occupies .desktop-player-video. Chromium controls live in
 * separate rows: Windows child-window airspace cannot support HTML overlays. */
export function installDesktopPlayer({g=globalThis,bridge=g.VantaraDesktop,engine,skipLoader=loadSkipTimes}={}) {
  if(!g.document?.body||typeof bridge?.playerViewport!=='function')return null;
  const doc=g.document;
  let panel,video,status,seek,time,pause,subtitles,audio,source,timing,releaseRoomSurface=null,roomModal=null,roomModalCleanup=null,session=null,position=0,duration=0,paused=false,ready=false,fullscreen=false,observer,previousFocus,revision=0,sourceRevision=0,lobbyUi=null,roomState=null,settings=null,serverSheet=null,entryView=null,playerInfo=null,nextEpisode=null,episodeSelect=null,speed=null,skipButton=null,skipResult=null,skipKey=null,skipController=null,skipPending=false,ended=false,thumbInfo=null,serverBusy=false;
  // طبقة أدوات الـAPK فوق الفيديو (overlay.js): ما تعرضه يُحفظ هنا ويُرسل إليها
  let askAudio=false,askedFor=null,playSeen=false;
  let seekDone=0,link=null,overlayServers=false,overlayRoutes=null,overlayRoutesDone=false,subtitleTrackList=[],audioTrackList=[],speedValue=1,fitValue='fit',volumeValue=100,subDelay=0,subSize=40,subPos=100,subBg='shadow',netInfo=null,skipLabel=null,buffering=false,failed=false,titleText='VANTARA',subtitleCommandRevision=0,loadProgress=0,loadEpoch=0,lastVolume=100;
  // مراحل المحرك الفعلية ← نسبة امتلاء شعار شاشة التحميل (كما يقيس الـAPK البيانات التي وصلت لا وقتًا وهميًا)
  const STAGE_PROGRESS={'engine-start':.06,'cache-selected':.1,'metadata':.16,'engine-ready':.22,'file-selected':.3,'downloading':.5,'player-start':.03,'player-ipc-ready':.05,'player-load':.8};
  // قياس المشغل للوحة «الشبكة» كالـAPK (PlayerActivity.showNetwork): كل حقل يُحدّث من حدثه ويبقى آخر قيمة معروفة.
  // stages: زمن كل مرحلة منذ فتح الجلسة (تجهيز ← المحرك ← التحميل ← المشغل ← أول إطار).
  const NET_FIELDS={downloadSpeed:'torrentBps',peers:'peers',seeds:'seeds',aheadMs:'aheadMs',inputBps:'inputBps',videoBps:'videoBps',videoHeight:'videoHeight'};
  // هوية البناء كما مرّرتها العملية الرئيسية إلى preload (channel.json): أول سطور التقرير
  const appBuild={version:bridge?.version??null,channel:bridge?.channel??null,build:bridge?.build??null,sourceSha:bridge?.sourceSha??null};
  function freshNet(prev){return {openAt:Date.now(),tapAt:engine.playRequestedAt?.({session})??null,stages:{},trace:[],server:prev?.server??null,app:appBuild};}
  // تشخيص البدء من عملية الخدمات (startup-trace.mjs): المرحلة وزمنها بساعتها، وأرقام آمنة فقط
  // كل حقل رقمي نظّفه سجل البدء في الخدمات (startup-trace) يبقى مع حدثه: تفصيل Metadata وأسباب الانتظار (DeepTrace)
  function addTrace(prev,event){const next={...(prev??freshNet(null))};const detail={};for(const [k,v] of Object.entries(event))if(!['type','stage','elapsedMs','session','mode','waitMs'].includes(k)&&Number.isFinite(v))detail[k]=v;next.trace=[...(next.trace??[]),{stage:String(event.stage),ms:Number(event.elapsedMs)||0,...(event.mode?{mode:String(event.mode)}:{}),...(Number.isFinite(event.waitMs)?{waitMs:event.waitMs}:{}),...(Object.keys(detail).length?{detail}:{})}].slice(-80);return next;}
  function mergeNet(prev,event){const next={...(prev??freshNet(null))};for(const [from,to] of Object.entries(NET_FIELDS))if(Number.isFinite(event[from])&&event[from]>=0)next[to]=event[from];return next;}
  function markStage(prev,stage){const next={...(prev??freshNet(null))};if(next.stages[stage]==null)next.stages={...next.stages,[stage]:Date.now()-next.openAt};return next;}
  const httpsArt=url=>typeof url==='string'&&/^https:\/\//i.test(url)?url:null;
  const node=(tag,text,attrs={})=>{const el=doc.createElement(tag);if(text!=null)el.textContent=text;for(const [key,value]of Object.entries(attrs))el.setAttribute(key,String(value));return el;};
  const tell=(text,error=false)=>{if(status){status.textContent=safeMessage(text);status.dataset.error=String(error);}link?.push(true);};
  let retryRevision = null;
  async function retry() {
    const id = session, rev = revision;
    if (!id || !engine.retryPlayback || retryRevision === rev) return;
    retryRevision = rev;
    try {
      await engine.retryPlayback({session:id});
    } catch (error) {
      if (session === id && revision === rev) tell(error.message, true);
    } finally {
      if (retryRevision === rev) retryRevision = null;
    }
  }
  const command=async(name,value)=>{if(!session)return;if(!ready){if(failed&&name==='pause')return retry();if(!failed)tell('انتظر بدء الفيديو…');return;}const id=session,rev=revision,subtitleChoice=['subtitle-select','subtitle-off','subtitle-load'].includes(name),choice=subtitleChoice?++subtitleCommandRevision:0;try{if(engine.playerCommand)await engine.playerCommand({session:id,command:name,value});else await bridge.playbackCommand({session:id,command:name,value});}catch(error){if(session===id&&revision===rev&&(!subtitleChoice||choice===subtitleCommandRevision))tell(error.message,true);}};
  const viewport=(hidden=false)=>{
    if(!video||!session)return;
    const rect=video.getBoundingClientRect?.();if(!rect)return;
    const width=g.innerWidth??doc.documentElement.clientWidth,height=g.innerHeight??doc.documentElement.clientHeight;
    if(!Number.isFinite(width)||!width||!Number.isFinite(height)||!height)return;
    const id=session,rev=revision;
    void bridge.playerViewport({session:id,x:Math.max(0,rect.x??rect.left),y:Math.max(0,rect.y??rect.top),width:Math.max(0,rect.width),height:Math.max(0,rect.height),viewportWidth:width,viewportHeight:height,hidden:hidden||!!roomState?.visible||!!roomModal||!!settings&&!settings.hidden}).catch(error=>{if(session===id&&revision===rev)tell(error.message,true);});
  };
  // ───── مؤقت النوم: بالدقائق من الآن، أو نهاية الحلقة ─────
  let sleep={choice:'0',at:0};
  const setSleep=choice=>{const minutes=Number(choice);sleep={choice,at:minutes>0?Date.now()+minutes*60000:0};link?.push(true);};
  const checkSleep=()=>{if(sleep.at&&Date.now()>=sleep.at&&!paused){setSleep('0');void command('pause',true);tell('انتهى مؤقت النوم');}};
  const skipped=new Set();
  const refreshSkip=()=>{
    if(ready&&duration>0&&duration-position<90000&&Number(playerInfo?.total)>Number(playerInfo?.episode)&&!artWork)void episodeArt();
    let segment=activeSegment(skipResult?.timings,position);
    // «تُتخطى وحدها» مرة لكل مقطع: من رجع إليه بنفسه يريده، فيبقى له الزر. وفي الغرفة لا يقفز أحد بالجميع
    const wish=segment&&(playerInfo?.play?.[segment.opening?'intro':'outro']??'ask'),mark=segment&&`${session}:${playerInfo?.episode}:${segment.opening}`;
    if(wish==='off')segment=null;
    else if(wish==='auto'&&ready&&!playerInfo.together&&!playerInfo.clip&&!skipped.has(mark)){skipped.add(mark);void command('seek',segment.interval.endMs);segment=null;}
    const label=segment?(segment.opening?'تخطي المقدمة':'تخطي النهاية'):null;if(label!==skipLabel){skipLabel=label;link?.push(true);}
    if(skipButton){skipButton.hidden=!segment;skipButton.textContent=segment?.opening?'تخطي المقدمة':'تخطي النهاية';skipButton.onclick=()=>segment&&void command('seek',segment.interval.endMs);}
    if(!playerInfo||playerInfo.section==='cinema'||duration<=0||(!playerInfo.malId&&!playerInfo.anilistId))return;
    const key=`${session}:${playerInfo.episode}:${Math.round(duration/1000)}`;if(skipKey===key)return;
    skipKey=key;skipController?.abort();skipController=new AbortController();
    skipPending=true;link?.push(true);
    void skipLoader({malId:playerInfo.malId,anilistId:playerInfo.anilistId,episode:Number(playerInfo.episode),durationMs:duration,signal:skipController.signal}).then(result=>{if(skipKey!==key||!panel)return;skipPending=false;skipResult=result;refreshSkip();link?.push(true);}).catch(()=>{if(skipKey===key){skipPending=false;skipResult={status:'FAILED'};link?.push(true);}});
  };
  // صور الحلقات وأسماؤها في ورقة «الحلقات» وبطاقة «التالية»، من المصدر نفسه الذي يقرؤه الجوال (PlayerActivity.fetchEpisodeArt).
  // تُرسل للطبقة مرة حين تصل أو تُطلب، لا مع كل تقدّم
  let artWork=null,artMap=null,artNews=false,windowState={maximized:false};
  if(bridge.ownFrame===true)void Promise.resolve(bridge.windowControl?.({action:'state'})).then(s=>{if(s)windowState={maximized:s.maximized===true};},()=>{});
  async function episodeArt(){
    const id=session,work=playerInfo?.section==='anime'?Number(playerInfo.anilistId):0;
    if(!(work>0))return;
    if(artWork===work){if(artMap){artNews=true;link?.push(true);}return;}
    artWork=work;artMap=null;
    try{
      const out=await bridge.requestResource?.({url:`https://api.ani.zip/mappings?anilist_id=${work}`,json:true,limit:4*1024*1024,timeout:12000});
      const found={};
      for(const [k,e] of Object.entries(JSON.parse(out?.text??'{}')?.episodes??{})){const n=Number(k);if(!Number.isSafeInteger(n)||n<1||n>3000)continue;const title=[e?.title?.ar,e?.title?.en].find(t=>typeof t==='string'&&t.trim());found[n]={title:title?String(title).slice(0,160):null,image:httpsArt(e?.image)};}
      if(artWork===work){artMap=found;if(session===id){artNews=true;link?.push(true);}}
    }catch{if(artWork===work)artWork=null;}
  }
  const takeArt=()=>{if(!artNews)return{};artNews=false;return{episodeArt:artMap};};
  const episode=async n=>{const id=session;try{await engine.changeEpisode?.({session:id,episode:Number(n)});}catch(error){if(session===id)tell(error.message,true);}};
  const update=()=>{if(!panel)return;pause.innerHTML=glyph(paused?'play':'pause',{size:30,filled:true});pause.setAttribute('aria-label',paused?'تشغيل الفيديو':'إيقاف الفيديو مؤقتًا');seek.max=String(duration||1);seek.value=String(Math.min(position,duration||position));seek.style.setProperty('--seek',`${duration?Math.min(100,position/duration*100):0}%`);seek.disabled=!ready||!duration;time.textContent=`${clock(position)} / ${clock(duration)}`;refreshSkip();link?.push();};
  const closeRoomSheet=()=>{
    const cleanup=roomModalCleanup;roomModalCleanup=null;roomModal?.remove();roomModal=null;
    try{cleanup?.();}catch{}
    serverSheet=null;serverBusy=false;viewport();
  };
  const dismiss=()=>{link?.close();link=null;overlayServers=false;overlayRoutes=null;skipController?.abort();skipKey=null;skipResult=null;playerInfo=null;viewport(true);roomState=null;lobbyUi?.destroy();lobbyUi=null;roomModal?.remove();roomModal=null;const cleanup=roomModalCleanup;roomModalCleanup=null;try{cleanup?.();}catch{}serverSheet=null;releaseRoomSurface?.();releaseRoomSurface=null;observer?.disconnect();observer=null;revision++;panel?.remove();panel=null;session=null;ready=false;previousFocus?.focus?.();};
  // keepRoom: الغرفة انتقلت لموسم آخر (تُعرض غرفته فورًا)، فالمشغّل يُغلق دون الخروج منها
  const close=async(keepRoom)=>{const id=session;if(!id)return;if(keepRoom!==true)engine.leavePlayerRoom?.({session:id});viewport(true);dismiss();try{await Promise.all([engine.closeSession?.({session:id}),bridge.stopPlayback({session:id}),bridge.playerFullscreen?.({enabled:false})]);}catch{}fullscreen=false;};
  const button=(label,action,fn)=>{const b=node('button',label,{'type':'button','data-action':action,'aria-label':label,title:label});b.onclick=fn;return b;};
  const iconButton=(label,action,icon,fn)=>{const b=button(label,action,fn);b.innerHTML=glyph(action==='fullscreen'?'full':icon,{size:24});return b;};
  // The native mpv child window hides DOM mounted in the main renderer.
  // Send the live room roster to the transparent controls window instead.
  const overlayPeople=()=>{
    const hub=session&&engine.roomHub?.({session});
    const room=hub?.session?.room;
    if(!room||room.status==='closed')return [];
    return (room.roster??[]).slice(0,24).map(r=>{
      const person=hub.person?.(r.userId);
      return {userId:String(r.userId??''),name:String(r.name||person?.displayName||'صديق'),
        avatarKey:r.avatarKey||person?.avatarKey||null,state:String(r.state||'preparing'),host:!!r.host};
    });
  };
  // لوحة الغرفة داخل طبقة المشغّل كالـAPK (TogetherPlayer.openPanel): الأعضاء بحالتهم ومصدرهم وموضعهم، ومن لم يدخل
  // بعد، والوضع ومغادرة الغرفة — بدل نافذة فوق شاشة سوداء تُخفي الفيديو وزر «إغلاق» نصي.
  const overlayRoom=()=>{
    const hub=session&&engine.roomHub?.({session}),room=hub?.session?.room;
    if(!room||room.status==='closed'||!playerInfo?.together)return null;
    const now=room.clock?.serverNow?.()??Date.now(),media=room.timeline?.media??hub.session.media??{};
    const person=id=>hub.person?.(id)??{userId:id,displayName:'صديق'};
    const members=(room.roster??[]).slice(0,24).map(r=>{
      const p=person(r.userId),live=r.state==='playing'&&Number.isFinite(r.pos)&&Number.isFinite(r.at);
      return {userId:String(r.userId??''),name:String(r.name||p.displayName||'صديق'),avatarKey:p.avatarKey||r.avatarKey||null,state:String(r.state||'preparing'),
        host:!!r.host,me:r.userId===room.me,source:typeof r.source==='string'?r.source:null,
        posMs:Number.isFinite(r.pos)?Math.max(0,r.pos+(live?Math.max(0,now-r.at):0)):null,driftMs:Number.isFinite(r.driftMs)?r.driftMs:null,sameVersion:r.sameVersion===false?false:null};
    });
    const pending=pendingInvitees(room.info?.invited??hub.session.invited,room.roster??[],room.me,person).slice(0,24)
      .map(p=>({userId:String(p.userId),name:String(p.displayName??'صديق'),avatarKey:p.avatarKey??null}));
    return {mode:room.info?.mode??hub.session.mode??'sync',host:!!room.isHost,status:String(room.status??''),label:String(media.label??''),members,pending};
  };
  const overlaySnapshot=()=>{
    const info=playerInfo??{},server=info.server??null,movie=info.section==='cinema'&&!(Number(info.total)>1);
    const code=server?.code??null,q=Number(server?.quality)||null;
    return {title:info.title??titleText,subtitle:movie?'فيلم':`الحلقة ${info.episode??''}`,
      tone:info.section==='cinema'||info.media?.kind==='cinema'?'cinema':'anime',position,duration,paused,ready,buffering,seekDone,
      status:{text:status?.textContent??'',error:status?.dataset.error==='true'},total:Number(info.total)||0,episode:Number(info.episode)||1,movie,canChangeEpisode:info.canChangeEpisode!==false,
      sources:info.sources??[],cuts:['opening','ending'].flatMap(k=>{const t=skipResult?.timings?.[k];return t?[t.startMs,t.endMs]:[];}).filter(Number.isFinite),...takeArt(),frame:bridge.ownFrame===true?windowState:null,candidate:info.candidate??null,art:{backdrop:httpsArt(info.backdrop)??httpsArt(info.media?.banner),logo:httpsArt(info.logo)??httpsArt(info.media?.logo)},loadProgress,loadEpoch,quality:q,serverCode:code,subtitles:subtitleTrackList,audio:audioTrackList,askAudio,tuneWork:Boolean(info.tune?.work),play:info.play??null,sleep:{choice:sleep.choice,done:sleep.done===true,left:sleep.at?Math.max(1,Math.ceil((sleep.at-Date.now())/60000)):null},speed:speedValue,fit:fitValue,volume:volumeValue,fullscreen,
      thumb:thumbInfo,ended,clip:info.clip??null,canRecommend:info.canRecommend===true,canMoment:info.canMoment===true&&!info.together,season:info.season??null,friends:Array.isArray(info.friends)?info.friends:[],skip:skipLabel,skipStatus:playerInfo?.section==='cinema'?null:skipStatusText(skipResult,skipPending,sec=>{const s=Math.max(0,Math.floor(sec));return `${Math.floor(s/60)}:${String(s%60).padStart(2,'0')}`;}),skipPending,net:netInfo,bufferedMs:Number.isFinite(netInfo?.aheadMs)?position+netInfo.aheadMs:null,diskMs:Number.isFinite(netInfo?.diskAheadMs)?position+netInfo.diskAheadMs:null,people:overlayPeople(),room:overlayRoom(),synced:!!info.synced,subtitleDelay:subDelay,subtitleSize:subSize,subtitlePosition:subPos,subtitleBackground:subBg,together:!!info.together,videoOffsetMs:Number(info.videoOffsetMs)||0,...(overlayServers?{routes:overlayRoutes??[],routesDone:overlayRoutesDone}:{})};
  };
  const switchTo=async(id,find)=>{const rev=revision,choice=++sourceRevision;try{const selected=await find();if(session===id&&revision===rev&&sourceRevision===choice&&selected?.candidate)await engine.switchSource({session:id,candidate:selected.candidate,position});}catch(error){if(session===id&&revision===rev&&sourceRevision===choice)tell(error.message,true);}};
  // ───── «اللحظة» (overlay-moment.js): الفيديو يبقى يعمل، ويدور داخل المقطع، ثم يعود إلى موضعه وحاله ─────
  let studio=null;
  async function momentThumb(id,ms){
    const rev=revision;let frame=null;
    try{frame=await bridge.previewFrame?.({session:id,positionMs:ms,stepMs:1000});}catch{/* الشريط يكمل بلا هذه الصورة */}
    if(session!==id||revision!==rev||!studio)return;
    thumbInfo={ms,src:frame?.available&&frame.src?frame.src:null};link?.push(true);
  }
  const momentCommand=(id,name,value)=>{
    if(name==='moment-open'){studio={position,paused};return;}
    if(!studio)return;
    switch(name){
      case 'moment-frame':if(value&&typeof value==='object')void command('video-frame',value);break;
      case 'moment-loop':
        void command('loop',value&&Number.isFinite(value.start)&&value.end>value.start?{start:value.start,end:value.end}:null);
        if(value)void command('seek',Math.max(0,value.start));
        void command('pause',false);break;
      case 'moment-scrub':if(Number.isFinite(value)){void command('loop',null);void command('pause',true);void command('seek',Math.max(0,value));}break;
      case 'moment-still':if(Number.isFinite(value)){void command('loop',null);void command('pause',true);void command('seek',Math.max(0,value));}break;
      case 'moment-thumb':if(Number.isFinite(value))void momentThumb(id,Math.max(0,value));break;
      case 'moment-send':void Promise.resolve().then(()=>engine.queueMoment?.({session:id,...value})).catch(error=>tell(error.message,true));break;
      case 'moment-close':{const back=studio;void command('loop',null);void command('seek',back.position);void command('pause',back.paused);thumbInfo=null;break;}
    }
  };
  async function requestThumb(id, value) {
    if (!ready || !Number.isFinite(value) || typeof bridge.previewFrame !== 'function') return;
    const positionMs = Math.round(value / 10000) * 10000;
    if (thumbInfo?.ms === positionMs) return;
    const rev = revision;
    try {
      const frame = await bridge.previewFrame({session:id,positionMs});
      if (session !== id || revision !== rev || !frame?.available || !frame.src) return;
      thumbInfo = {ms:frame.positionMs,src:frame.src};
      link?.push(true);
    } catch { /* المعاينة لا توقف الفيديو */ }
  }
  const overlayCommand=message=>{
    const id=session,value=message.value;if(!id)return;
    if(message.name.startsWith('moment-'))return momentCommand(id,message.name,value);
    switch(message.name){
      // ضبط من لوحات المشغّل: يُحفظ في الإعدادات ويصل mpv، والطبقة تأخذ قيمته الجديدة
      case 'set':{const play=engine.setPlay?.({session:id,id:String(value?.id??''),value:value?.value});if(play&&playerInfo){playerInfo={...playerInfo,play};link?.push(true);}break;}
      case 'sleep':if(['0','end','30','60','90'].includes(value))setSleep(value);break;
      case 'retry':void retry();break;
      case 'pause':void command('pause',!!value);break;
      case 'seek':if(Number.isFinite(value))void command('seek',Math.max(0,value));break;
      case 'seek-by':if(Number.isFinite(value))void command('seek',Math.max(0,Math.min(duration||position+value,position+value)));break;
      case 'close':void close();break;
      case 'fullscreen':panel?.querySelector('[data-action="fullscreen"]')?.click();break;
      case 'room':engine.openPlayerRoom?.({session:id});break;
      case 'room-mode':if(value==='sync'||value==='free')engine.roomHub?.({session:id})?.session?.room?.setMode?.(value);break;
      case 'room-leave':engine.leavePlayerRoom?.({session:id});tell('خرجت من الغرفة');link?.push(true);break;
      case 'settings':showSettings();break;
      // من لوحات المشغل (كالـAPK): ترجمة إضافية برابط HTTPS، وإعادة جلب توقيت المقدمة والنهاية
      case 'subtitle-load':if(typeof value==='string'&&/^https:\/\/\S+$/i.test(value)&&value.length<=2048)void command('subtitle-load',{url:value,lang:'ar',label:'ترجمة إضافية',select:true});break;
      case 'recommend':void Promise.resolve().then(()=>engine.queueRecommendation?.({session:id,toId:typeof value==='string'&&value?value:null})).catch(error=>tell(error.message,true));break;
      // صورة شريط التقدم: تُطلب من المحرك (إطار مصغّر لكل 10 ث) وتصل الطبقة مع الحالة التالية
      case 'thumb':void requestThumb(id,value);break;
      case 'skip-refetch':skipKey=null;skipResult=null;refreshSkip();break;
      case 'fit':if(value==='fit'||value==='fill'){fitValue=value;void command('video-fit',value);overlayCommand({session:id,name:'set',value:{id:'play.fill',value:value==='fill'}});link?.push(true);}break;
      case 'volume':if(Number.isFinite(value)){volumeValue=Math.max(0,Math.min(100,Math.round(value)));void command('volume',volumeValue);link?.push(true);}break;
      case 'speed':if(Number.isFinite(value)){speedValue=value;void command('speed',value);link?.push(true);}break;
      case 'episode':if(Number.isSafeInteger(value))void episode(value);break;
      case 'source':void switchTo(id,async()=>({candidate:String(value)}));break;
      case 'pick':void switchTo(id,()=>engine.pick({session:id,route:String(value)}));break;
      case 'best':void switchTo(id,()=>engine.best({session:id}));break;
      case 'servers-open':overlayServers=true;void refreshServers();break;
      case 'servers-close':overlayServers=false;break;
      case 'episodes-open':void episodeArt();break;
      case 'window':if(bridge.ownFrame===true&&typeof value==='string')void Promise.resolve(bridge.windowControl?.({action:value})).catch(()=>{});break;
      case 'subtitle-select':{const at=value?.id??value,track=subtitleTrackList.find(t=>t.id===at);if(Number.isSafeInteger(at))void command('subtitle-select',at);if(track)engine.keepTune?.({session:id,kind:'subs',lang:track.lang,scope:value?.scope});break;}
      case 'subtitle-off':void command('subtitle-off');engine.keepTune?.({session:id,kind:'subs',off:true,scope:value?.scope});break;
      case 'subtitle-delay':if(Number.isFinite(value)&&Math.abs(value)<=60000){subDelay=value;void command('subtitle-delay',value);link?.push(true);}break;
      case 'subtitle-size':if(Number.isFinite(value)){subSize=Math.max(20,Math.min(80,value));void command('subtitle-size',subSize);link?.push(true);}break;
      case 'subtitle-background':if(value==='shadow'||value==='box'){subBg=value;void command('subtitle-background',value);link?.push(true);}break;
      case 'subtitle-position':if(Number.isFinite(value)&&value>=0&&value<=100){subPos=value;void command('subtitle-position',value);link?.push(true);}break;
      case 'audio-select':{const at=value?.id??value,track=audioTrackList.find(t=>t.id===at);if(Number.isSafeInteger(at))void command('audio-select',at);if(track)engine.keepTune?.({session:id,kind:'audio',lang:track.lang,scope:value?.scope,last:askAudio});break;}
      // سُئل عن الصوت فاختار أو أغلق القائمة: الفيديو يكمل
      case 'audio-asked':if(askAudio){askAudio=false;void command('pause',false);link?.push(true);}break;
      case 'skip':skipButton?.click();break;
      case 'clip-again':if(playerInfo?.clip){ended=false;void command('seek',playerInfo.clip.start);void command('pause',false);link?.push(true);}break;
      case 'clip-on':ended=false;void Promise.resolve(engine.endClip?.({session:id})).then(()=>sources()).catch(error=>tell(error.message,true));link?.push(true);break;
      case 'video-offset':if(Number.isFinite(value)&&Math.abs(value)<=120000&&typeof engine.setVideoOffset==='function')void Promise.resolve(engine.setVideoOffset({session:id,ms:value})).then(()=>sources(),error=>tell(error.message,true));break;
      case 'key':if(typeof value==='string')keyboard({key:value,target:{},preventDefault(){}});break;
    }
  };
  const showSettings=()=>{settings.hidden=false;viewport();settings.querySelector('button')?.focus?.();};

  function ensureStyles(){for(const [id,path]of [['desktop-shared-player-style','../pwa/player/player.css'],['desktop-player-style','./player.css'],['desktop-server-style','../v35/server-sheet.css']])if(!doc.getElementById(id)){const link=node('link',null,{id,rel:'stylesheet',href:new URL(path,import.meta.url).href});doc.head.append(link);}}
  function stepper(input){const wrap=node('div',null,{class:'desktop-player-step',dir:'ltr'});const change=delta=>{input.value=String(Math.max(Number(input.min),Math.min(Number(input.max),Number(input.value)+delta)));input.dispatchEvent(new doc.defaultView.Event('change'));};wrap.append(button('−','timing-minus',()=>change(-.5)),input,button('+','timing-plus',()=>change(.5)));return wrap;}
  function showSheet(build,full=false) {
    closeRoomSheet();
    const layer=node('section',null,{class:'desktop-room-layer',role:'dialog','aria-modal':'true'});
    const body=node('div',null,{class:'desktop-room-body'});
    if(!full){const closeButton=button('إغلاق','room-close',closeRoomSheet);closeButton.classList.add('desktop-room-close');body.append(closeButton);}
    else layer.classList.add('desktop-room-layer--servers');
    layer.append(body);panel.append(layer);roomModal=layer;viewport();
    roomModalCleanup=build(body)??null;return closeRoomSheet;
  }
  async function showServers() {
    const id=session,rev=revision;if(!id)return;
    let state;try{state=await engine.playerState?.({session:id});}catch(error){if(session===id)tell(error.message,true);return;}if(session!==id||revision!==rev)return;
    // نفس ورقة السيرفرات العادية بفنها: بنر الحلقة وشعار العمل (كان المضيف من الغرفة يرى نصف شاشة أسود واسم العمل فقط).
    // الفن نفسه الذي تعرضه الغرفة (resolveArt)، ولا ننتظره أكثر من 700ms: بعدها البنر/الغلاف المتاح.
    const hubMedia=engine.roomHub?.({session:id})?.session?.media??{};
    const baseMedia={...(state?.media??{}),...hubMedia,episode:state?.episode??hubMedia.episode,title:hubMedia.title??state?.media?.title??state?.title};
    const art=await Promise.race([resolveArt(baseMedia).catch(()=>null),new Promise(r=>setTimeout(()=>r(null),700))]);if(session!==id||revision!==rev)return;
    const movie=(state?.section==='cinema'||baseMedia.kind==='cinema')&&!(Number(state?.total)>1);
    const sheetMedia={title:state?.title??baseMedia.title??'VANTARA',logo:art?.logo??baseMedia.logo??null,
      backdrop:art?.banner??baseMedia.banner??state?.poster??baseMedia.cover??null,backdropFallback:state?.poster??baseMedia.cover??null,
      label:movie?'فيلم':`الحلقة ${state?.episode??baseMedia.episode??''}`,episodeTitle:art?.episodeTitle??baseMedia.episodeTitle??null};
    showSheet(body=>{
      const el=(tag,cls,text)=>{const n=node(tag,text);if(cls)n.className=cls;return n;};
      // الاختيار يبقى ظاهرًا وهو يتجهّز: الصف المختار «يبدأ…» والزر «نجهّز التشغيل…» إلى أن يبدأ المحرك تحويل المصدر،
      // ثم تُغلق الورقة والغرفة تكمل التقدم (الشعار يتلوّن). كانت تُغلق فورًا فلا يُعرف هل أخذ الاختيار أم لا.
      const pick=async route=>{
        if(serverBusy)return;serverBusy=true;void refreshServers();
        try{const selected=await engine.pick({session:id,route:route.id});if(session!==id||serverSheet!==ui||!selected.candidate){serverBusy=false;void refreshServers();if(session===id&&serverSheet===ui&&!selected?.candidate)tell('لم يعمل هذا السيرفر، جرّب غيره',true);return;}
          await engine.switchSource({session:id,candidate:selected.candidate,position});serverBusy=false;if(serverSheet===ui)closeRoomSheet();}
        catch(error){serverBusy=false;void refreshServers();tell(error.message,true);}
      };
      const ui=serverSheet=createServerSheet(body,{el,title:sheetMedia.title,kicker:sheetMedia.label,media:sheetMedia,onBack:closeRoomSheet,onPick:pick,
        onBest:async()=>{if(serverBusy)return;serverBusy=true;void refreshServers();try{const best=await engine.best({session:id});if(session===id&&serverSheet===ui&&best.candidate){await engine.switchSource({session:id,candidate:best.candidate,position});serverBusy=false;if(serverSheet===ui)closeRoomSheet();}else{serverBusy=false;void refreshServers();}}catch(error){serverBusy=false;void refreshServers();tell(error.message,true);}}});
      void refreshServers();
    },true);
  }
  async function refreshServers(){const ui=serverSheet,id=session;if((!ui&&!overlayServers)||!id)return;try{const data=await engine.routes({session:id});if(session!==id)return;if(ui&&serverSheet===ui)ui.update({routes:data.routes,settled:data.done,busy:serverBusy,status:{text:serverBusy?'نجهّز السيرفر الذي اخترته…':data.done?'':'نجلب السيرفرات…',spin:serverBusy||!data.done}});if(overlayServers){overlayRoutes=data.routes;overlayRoutesDone=!!data.done;link?.push(true);}}catch(error){if(session===id)tell(error.message,true);}}
  async function sources(){const id=session,rev=revision;try{const state=await engine.playerState?.({session:id});if(session!==id||revision!==rev||!source||!state)return;playerInfo=state;
    // ما يبدأ به هذا التشغيل من الإعدادات: الملء والسرعة والنوم. مرة واحدة، ثم ما يختاره هنا
    if(!playSeen&&state.play){playSeen=true;fitValue=state.play.fill?'fill':'fit';if(!state.together)speedValue=state.play.speed??1;setSleep(state.together?'0':state.play.sleep??'0');}
    if(nextEpisode){nextEpisode.hidden=!(state.total>1);nextEpisode.disabled=state.canChangeEpisode===false||Number(state.episode)>=state.total;nextEpisode.onclick=()=>void episode(Number(state.episode)+1);}if(episodeSelect){episodeSelect.parentElement.hidden=!(state.total>1);episodeSelect.disabled=state.canChangeEpisode===false;episodeSelect.replaceChildren();for(let n=1;n<=Math.min(3000,state.total||0);n++){const o=node('option',`الحلقة ${n}`,{value:n});if(n===Number(state.episode))o.selected=true;episodeSelect.append(o);}}if(speed)speed.disabled=!!state.synced;refreshSkip();panel.dataset.tone=state.section==='cinema'||state.media?.kind==='cinema'?'cinema':'anime';const heading=panel.querySelector('header h2');if(heading)heading.textContent=state.title??heading.textContent;source.replaceChildren();for(const item of state.sources??[]){const o=node('option',item.label,{value:item.id});if(item.id===state.candidate)o.setAttribute('selected','');source.append(o);}source.disabled=(state.sources?.length??0)<2;
      if(timing){timing.disabled=!state.together||typeof engine.setVideoOffset!=='function';timing.value=String((state.videoOffsetMs??0)/1000);}
      link?.push(true);
    }catch{}}
  function open(event){
    if(panel&&session===event.session){revision++;ended=false;sleep.done=false;thumbInfo=null;skipController?.abort();skipKey=null;skipResult=null;duration=0;ready=false;failed=false;loadProgress=0;loadEpoch++;netInfo=freshNet(netInfo);tell('');void sources();return;}
    dismiss();studio=null;previousFocus=doc.activeElement;session=event.session;loadProgress=0;loadEpoch++;position=0;duration=0;paused=false;ready=false;failed=false;buffering=false;ended=false;thumbInfo=null;netInfo=freshNet(null);skipLabel=null;subtitleTrackList=[];audioTrackList=[];speedValue=1;fitValue='fit';subDelay=0;subSize=40;subPos=100;subBg='shadow';sleep={choice:'0',at:0};playSeen=false;titleText=event.title??'VANTARA';
    ensureStyles();
    panel=node('section',null,{class:'desktop-player pwa-player pp--shown v35','aria-label':'مشغل VANTARA'});
    const header=node('header');header.append(iconButton('عودة','close','back',()=>void close()),node('h2',event.title??'VANTARA'));
    header.append(iconButton('شاهد مع أصدقائك','room','users',()=>engine.openPlayerRoom?.({session})),iconButton('ملء الشاشة','fullscreen','sidebar',async()=>{const enabled=!fullscreen,id=session;try{await bridge.playerFullscreen({enabled});fullscreen=enabled;viewport();}catch(error){if(session===id)tell(error.message,true);}link?.push(true);}));
    header.append(iconButton('خيارات المشغل','menu','more',showSettings));
    video=node('div',null,{class:'desktop-player-video','aria-label':'الفيديو'});video.append(node('div','يجهز الفيديو…',{class:'desktop-player-placeholder'}));
    const controls=node('div',null,{class:'desktop-player-controls'}),row=node('div',null,{class:'desktop-player-row'});
    pause=button('إيقاف مؤقت','pause',()=>void command('pause',!paused));
    seek=node('input',null,{type:'range',min:0,max:1,step:1000,'aria-label':'موضع الفيديو','data-control':'seek',class:'desktop-player-seek'});seek.onchange=()=>void command('seek',Number(seek.value));
    time=node('span',null,{class:'desktop-player-time'});row.classList.add('desktop-player-progress');row.append(seek,time);controls.append(row);
    const transport=node('div',null,{class:'desktop-player-transport'});pause.classList.add('desktop-player-play');
    transport.append(button('−10 ث','back',()=>void command('seek',Math.max(0,position-10000))),pause,button('+10 ث','forward',()=>void command('seek',Math.min(duration||position+10000,position+10000))));
    const tools=node('div',null,{class:'desktop-player-tools'});tools.append(iconButton('اختر السيرفر','servers','server',()=>void showServers()),iconButton('الترجمة والصوت','tracks','translate',showSettings),iconButton('إعدادات المشغل','settings','settings',showSettings));
    nextEpisode=iconButton('الحلقة التالية','next-episode','play',()=>{});nextEpisode.hidden=true;tools.append(nextEpisode);skipButton=button('تخطي المقدمة','skip-segment',()=>{});skipButton.hidden=true;skipButton.classList.add('desktop-player-skip');transport.append(tools,skipButton);controls.append(transport);
    settings=node('section',null,{class:'desktop-player-settings',role:'dialog','aria-label':'إعدادات المشغل'});settings.hidden=true;const settingsClose=iconButton('إغلاق الإعدادات','settings-close','close',()=>{settings.hidden=true;viewport();});settings.append(settingsClose,node('h2','إعدادات المشغل'),button('شاهد مع أصدقائك','invite',()=>{settings.hidden=true;viewport();engine.openPlayerRoom?.({session});}));panel.append(settings);
    const tracks=node('div',null,{class:'desktop-player-row'});
    const select=(label,key)=>{const l=node('label',label),s=node('select',null,{'aria-label':label,'data-control':key});l.append(s);tracks.append(l);return s;};
    episodeSelect=select('الحلقات','episodes');episodeSelect.onchange=()=>void episode(episodeSelect.value);
    source=select('المصدر والجودة','source');source.onchange=async()=>{const id=session;source.disabled=true;try{await engine.switchSource({session:id,candidate:source.value,position});}catch(error){tell(error.message,true);}finally{if(session===id)void sources();}};
    audio=select('الصوت','audio');audio.onchange=()=>void command('audio-select',Number(audio.value));
    subtitles=select('الترجمة','subtitle');subtitles.append(node('option','إيقاف الترجمة',{value:'off'}));subtitles.onchange=()=>void command(subtitles.value==='off'?'subtitle-off':'subtitle-select',subtitles.value==='off'?undefined:Number(subtitles.value));
    const timingLabel=node('label','توقيت الفيديو (ث)');
    timing=node('input',null,{type:'number',min:-120,max:120,step:.25,value:0,'aria-label':'تقديم أو تأخير نسختي مع الأصدقاء بالثواني','data-control':'video-offset'});
    timing.disabled=true;
    timing.onchange=async()=>{const id=session;const ms=Number(timing.value)*1000;
      if(!Number.isFinite(ms)||Math.abs(ms)>120000){tell('توقيت الفيديو من −120 إلى +120 ثانية',true);return;}
      try {await engine.setVideoOffset({session:id,ms});if(session===id)void sources();}
      catch(error){tell(error.message,true);if(session===id)void sources();}
    };
    timingLabel.append(stepper(timing));tracks.append(timingLabel);
    const delayLabel=node('label','تأخير الترجمة (ث)'),delay=node('input',null,{type:'number',min:-60,max:60,step:.25,value:0,'aria-label':'تأخير الترجمة بالثواني','data-control':'subtitle-delay'});delay.onchange=()=>void command('subtitle-delay',Number(delay.value)*1000);delayLabel.append(stepper(delay));tracks.append(delayLabel);
    speed=select('سرعة التشغيل','speed');for(const n of [.5,.75,1,1.25,1.5,1.75,2]){const o=node('option',`${n}×`,{value:n});if(n===1)o.selected=true;speed.append(o);}speed.onchange=()=>void command('speed',Number(speed.value));
    const fit=select('حجم العرض','fit');fit.append(node('option','احتواء',{value:'fit'}),node('option','ملء',{value:'fill'}));fit.onchange=()=>void command('video-fit',fit.value);
    for(const [label,key,min,max,value] of [['حجم الترجمة','subtitle-size',20,80,40],['موضع الترجمة','subtitle-position',0,100,100]]){const l=node('label',label),input=node('input',null,{type:'range',min,max,value,'aria-label':label,'data-control':key});input.onchange=()=>void command(key,Number(input.value));l.append(input);tracks.append(l);}
    const volumeLabel=node('label','الصوت'),volume=node('input',null,{type:'range',min:0,max:100,value:100,'aria-label':'مستوى الصوت'});volume.onchange=()=>void command('volume',Number(volume.value));volumeLabel.append(volume);tracks.append(volumeLabel);settings.append(tracks);
    const external=node('details'),summary=node('summary','تحميل ترجمة خارجية');external.append(summary);
    const form=node('form',null,{class:'desktop-player-url'}),url=node('input',null,{type:'url',required:'',placeholder:'https://…/subtitles.srt','aria-label':'رابط ترجمة HTTPS'}),submit=node('button','تحميل',{type:'submit'});form.append(url,submit);form.onsubmit=async e=>{e.preventDefault();submit.disabled=true;try{await command('subtitle-load',{url:url.value,lang:'ar',label:'ترجمة خارجية',select:true});}finally{submit.disabled=false;}};external.append(form);external.ontoggle=()=>viewport();settings.append(external);
    status=node('div','',{class:'desktop-player-status',role:'status','aria-live':'polite'});controls.append(status);
    panel.append(header,video,controls);
    const lobby=node('div',null,{class:'pp-lobby desktop-together-lobby'});lobby.hidden=true;panel.append(lobby);
    lobbyUi=createDesktopLobby({host:lobby,engine,session,chooseServer:()=>void showServers(),leave:()=>void close(),visibility:visible=>{panel.classList.toggle('pp--lobby',visible);viewport();}});
    doc.body.append(panel);
    {const id=session;link=createOverlayLink({bridge,session:id,snapshot:overlaySnapshot,onCommand:overlayCommand});
      void link?.open().then(ok=>{if(ok&&session===id&&panel){panel.classList.add('desktop-player--overlay');viewport();}});}
    const hub=engine.roomHub?.({session});
    if(hub?.useSurface){
      releaseRoomSurface=hub.useSurface({
        openSheet:build=>showSheet(build),
        closeSheet:closeRoomSheet,
        toast:message=>tell(message),
      });
    }
    update();void sources();
    if(g.ResizeObserver){observer=new g.ResizeObserver(()=>viewport());observer.observe(video);}
    viewport();header.querySelector('button')?.focus?.();
  }
  const tracks=(select,items,off=false)=>{if(!select)return;select.replaceChildren();if(off)select.append(node('option','إيقاف الترجمة',{value:'off'}));for(const track of items){const option=node('option',`${track.label}${track.lang&&track.lang!=='und'?` · ${track.lang}`:''}`,{value:track.id});if(track.selected)option.setAttribute('selected','');select.append(option);}select.disabled=!items.length;};
  const off=bridge.onEvent(event=>{
    if(event.type==='window/state'){windowState={maximized:event.maximized===true};link?.push(true);return;}
    if(event.type==='window/fullscreen'){fullscreen=event.enabled===true;viewport();g.requestAnimationFrame?.(()=>viewport());link?.push(true);return;}
    // «اللحظة» تعمل في مكان بطاقتها: لا لوحة مشغّل حتى تكبر (momentGrow)
    if(engine.isMoment?.({session:event.session}))return;
    if(event.type==='playback/preparing')open(event);
    if(event.session!==session)return;
    // نهاية الحلقة: المشغل يبقى على آخر إطار، والطبقة تعرض «الحلقة التالية» بعدّ تنازلي (كالـAPK)
    if(event.type==='playback/ended'){ended=event.ended===true;if(ended&&sleep.choice==='end'){sleep={choice:'0',at:0,done:true};tell('انتهى مؤقت النوم');}link?.push(true);return;}
    if(event.type==='playback/ready'){netInfo=markStage(netInfo,'ready');ready=true;failed=false;viewport();video.querySelector('.desktop-player-placeholder')?.remove();tell('');update();}
    if(event.type==='playback/action'){if(event.action==='fullscreen')panel.querySelector('[data-action="fullscreen"]').click();if(event.action==='close')keyboard({key:'Escape',target:{},preventDefault(){}});}
    if(['playback/progress','playback/state','playback/pause'].includes(event.type)){if(typeof event.buffering==='boolean')buffering=event.buffering;netInfo=mergeNet(netInfo,event);if(event.type==='playback/pause')link?.push(true);if(Number.isFinite(event.position))position=event.position;if(Number.isFinite(event.duration))duration=event.duration;if(typeof event.paused==='boolean')paused=event.paused;checkSleep();update();if(event.buffering)tell('ينتظر بيانات الفيديو…');else if(ready)tell('');}
    // Technical torrent stages stay in diagnostics; the player uses one quiet loading indicator.
    if(event.type==='playback/diagnostic'){netInfo=addTrace(netInfo,event);return;}
    // الجاهز على القرص قدّام موضع التشغيل (نافذة التورنت كل ثانيتين): طبقة باهتة تحت تخزين المشغّل
    if(event.type==='playback/cache'){if(Number.isFinite(event.aheadSeconds)&&event.aheadSeconds>=0){netInfo={...(netInfo??freshNet(null)),diskAheadMs:event.aheadSeconds*1000};link?.push();}return;}
    if(event.type==='playback/stage'){netInfo=markStage(netInfo,event.stage);const p=STAGE_PROGRESS[event.stage];if(p>loadProgress){loadProgress=p;link?.push(true);if(roomState?.visible)void lobbyUi?.update({...roomState,progress:loadProgress});}return;}
    if(event.type==='playback/seek'){seekDone++;link?.push(true);}
    if(event.type==='playback/retrying')return;
    if(event.type==='playback/subtitles'){subtitleTrackList=(event.tracks??[]).map(({id,label,lang,selected})=>({id,label,lang,selected}));link?.push(true);tracks(subtitles,event.tracks??[],true);if(event.message)tell(event.message,true);}
    // ليس في الملف صوت من قائمته: يقف الفيديو وتُعرض أصواته مرة. في الغرفة لا يوقف أحد الجميع
    if(event.type==='playback/audio'&&event.why==='outside'&&playerInfo?.tune?.ask&&!playerInfo.together&&!playerInfo.clip&&askedFor!==event.session+(playerInfo.candidate??'')){askedFor=event.session+(playerInfo.candidate??'');askAudio=true;void command('pause',true);}
    if(event.type==='playback/audio'){audioTrackList=(event.tracks??[]).map(({id,label,lang,selected})=>({id,label,lang,selected}));link?.push(true);tracks(audio,event.tracks??[]);}
    if(event.type==='playback/error'){ready=false;failed=true;tell(event.message,true);viewport();update();}
    // حلّ محله تشغيل جديد (الحلقة التالية، سيرفر أو جودة أخرى): المشغّل يبقى بملء شاشته. كان يختفي ثواني ويرجع في النافذة
    if(event.type==='playback/closed'&&event.replaced)return;
    if(event.type==='playback/closed'){if(failed||roomState?.visible&&roomState.failed){viewport();return;}viewport(true);dismiss();if(fullscreen){fullscreen=false;void bridge.playerFullscreen({enabled:false});}}
  });
  /** البطاقة نفسها تكبر إلى المشغّل: مستطيل الفيديو يتحرك من مكانها إلى الشاشة، ونافذة mpv تتبعه في كل إطار، والفيديو يعمل. */
  const growListener=engine.addListener?.('momentGrow',event=>{
    open({session:event.session,title:event.title});
    ready=true;failed=false;position=event.position??0;duration=event.duration??0;video.querySelector('.desktop-player-placeholder')?.remove();tell('');update();void sources();
    const from=event.rect,to=video.getBoundingClientRect();
    if(!from||!to.width||reduced()){viewport();return;}
    panel.classList.add('desktop-player--growing');
    const id=session,move=run(video,[{transform:`translate(${from.x-to.left}px, ${from.y-to.top}px) scale(${from.width/to.width}, ${from.height/to.height})`},{transform:'none'}],{duration:DUR.big,easing:EASE.move});
    const until=performance.now()+DUR.big+34;
    const follow=()=>{if(session!==id)return;viewport();if(performance.now()<until)g.requestAnimationFrame(follow);else{move?.cancel?.();panel?.classList.remove('desktop-player--growing');viewport();}};
    follow();
  });
  const routeListener=engine.addListener?.('route',event=>{if(event?.session&&event.session!==session)return;void sources();void refreshServers();});
  const preparedListener=engine.addListener?.('prepared',event=>{if(event?.session===session){void sources();void refreshServers();}});
  const togetherListener=engine.addListener?.('desktopTogether',event=>{
    if(event.closed){if(event.session===session){roomState=null;void lobbyUi?.update({visible:false});viewport();}return;}
    if(!panel&&event.visible){entryView?.destroy();entryView=null;doc.documentElement.classList.remove('room-servers');open({session:event.session,title:event.media?.title??'VANTARA'});}
    if(event.session!==session)return;
    roomState=event;void lobbyUi?.update({...event,progress:loadProgress});void sources();
  });
  const entryListener=engine.addListener?.('desktopRoomEntry',event=>{
    entryView?.destroy();if(panel)void close(true);ensureStyles();
    entryView=openDesktopRoomEntry({document:doc,...event});
  });
  const noticeListener=engine.addListener?.('desktopNotice',event=>{if(event.session===session)tell(event.message,true);});
  // الصوت من لوحة المفاتيح (↑↓ و M) ومن الطبقة: قيمة واحدة تُرسل لـmpv وتُرسم في شريط الصوت
  const setVolume=v=>{volumeValue=Math.max(0,Math.min(100,Math.round(v)));if(volumeValue>0)lastVolume=volumeValue;void command('volume',volumeValue);link?.push(true);};
  const keyboard=e=>{if(entryView?.active&&e.key==='Escape'){e.preventDefault();entryView.leave();return;}if(!panel||/^(INPUT|SELECT|TEXTAREA)$/.test(e.target?.tagName))return;if([' ','ArrowLeft','ArrowRight','ArrowUp','ArrowDown','f','F','m','M','F11','Escape'].includes(e.key))e.preventDefault();if(e.key==='ArrowUp'||e.key==='ArrowDown'){setVolume(volumeValue+(e.key==='ArrowUp'?5:-5));return;}if(e.key==='m'||e.key==='M'){if(volumeValue>0){lastVolume=volumeValue;setVolume(0);}else setVolume(lastVolume||100);return;}if(e.key==='F11'){panel.querySelector('[data-action="fullscreen"]')?.click();return;}if(e.key===' ')void command('pause',!paused);const jump=(playerInfo?.play?.skip??10)*1000;if(e.key==='ArrowLeft')void command('seek',Math.max(0,position-jump));if(e.key==='ArrowRight')void command('seek',Math.min(duration||position+jump,position+jump));if(e.key==='f'||e.key==='F')panel.querySelector('[data-action="fullscreen"]').click();if(e.key==='Escape'&&roomModal){closeRoomSheet();return;}if(e.key==='Escape'&&settings&&!settings.hidden){settings.hidden=true;viewport();return;}if(e.key==='Escape')fullscreen?panel.querySelector('[data-action="fullscreen"]').click():void close();};
  g.addEventListener?.('keydown',keyboard);g.addEventListener?.('resize',viewport);
  return {close,dispose(){entryView?.destroy();void close();off?.();void routeListener?.remove?.();void preparedListener?.remove?.();void togetherListener?.remove?.();void noticeListener?.remove?.();void entryListener?.remove?.();void growListener?.remove?.();g.removeEventListener?.('keydown',keyboard);g.removeEventListener?.('resize',viewport);}};
}
