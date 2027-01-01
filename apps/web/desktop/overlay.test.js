import { diagnosticsUi } from '../lib/diagnostics-ui.js';
import {describe,expect,it,vi,afterEach} from 'vitest';
import {parseHTML} from 'linkedom';
import {createOverlayView,diagnosticText,PLAY_MORPH} from './overlay.js';
afterEach(()=>{vi.useRealTimers();vi.restoreAllMocks();});
function fixture(){
  vi.useFakeTimers();
  const {document}=parseHTML('<html><body></body></html>');
  const send=vi.fn();
  return {document,send,view:createOverlayView(document,send, {timers:globalThis})};
}
it('يخفي أزرار البداية بعد وصول أول إطار دون انتظار حركة الماوس',()=>{
  const {view}=fixture();
  view.update({ready:false,paused:false});
  view.update({ready:true,paused:false});
  expect(view.root.classList.contains('pp--shown')).toBe(true);
  vi.advanceTimersByTime(3500);
  expect(view.root.classList.contains('pp--shown')).toBe(false);
});
it('تحديثات التقدم لا تعيد إظهار الأدوات وتظهر عند تحريك الماوس',()=>{
  const {document,view}=fixture();view.update({ready:true,paused:false});
  vi.advanceTimersByTime(3500);view.update({position:15000});
  expect(view.root.classList.contains('pp--shown')).toBe(false);
  view.root.dispatchEvent(new document.defaultView.Event('mousemove'));
  expect(view.root.classList.contains('pp--shown')).toBe(true);
  vi.advanceTimersByTime(3500);expect(view.root.classList.contains('pp--shown')).toBe(false);
});
it('وقت الإيقاف: الأدوات تختفي بعد 5 ث بلا حركة لترى اللقطة، وزر «إخفاء الأدوات» يخفيها فورًا (قرار المالك)',()=>{
  const {document,view}=fixture();view.update({ready:true,paused:true});
  const hide=view.root.querySelector('[data-action="hide"]');
  expect(hide.hidden).toBe(false);
  vi.advanceTimersByTime(4000);expect(view.root.classList.contains('pp--shown')).toBe(true);
  vi.advanceTimersByTime(1500);expect(view.root.classList.contains('pp--shown')).toBe(false);
  // حركة الفأرة ترجعها، والزر يخفيها فورًا
  {const e=new document.defaultView.Event('mousemove');Object.defineProperty(e,'screenX',{value:10});Object.defineProperty(e,'screenY',{value:10});view.root.dispatchEvent(e);}
  expect(view.root.classList.contains('pp--shown')).toBe(true);
  hide.click();expect(view.root.classList.contains('pp--shown')).toBe(false);
  // أثناء التشغيل لا يظهر الزر، والإخفاء بعد 3 ث كما كان
  view.update({paused:false});expect(hide.hidden).toBe(true);
  {const e=new document.defaultView.Event('mousemove');Object.defineProperty(e,'screenX',{value:20});Object.defineProperty(e,'screenY',{value:20});view.root.dispatchEvent(e);}
  vi.advanceTimersByTime(3500);expect(view.root.classList.contains('pp--shown')).toBe(false);
});

// مكان واحد لكل الأوراق: أقصى اليمين فوق الأدوات (قرار المالك، 4 ديسمبر 2026). كانت كل ورقة فوق زرها
it('opens every dialog in one place at the far right above the row, and restores focus on Escape',()=>{
  const {document,view}=fixture();
  const button=view.root.querySelector('[data-action="subtitles"]');
  button.getBoundingClientRect=()=>({left:900,right:940,top:650,bottom:690,width:40,height:40});
  view.root.getBoundingClientRect=()=>({left:0,top:0,width:1000,height:720});
  view.open.subtitles();
  const sheet=view.root.querySelector('.pp-sheet');
  expect(sheet.dataset.kind).toBe('subtitles');
  expect(sheet.style.bottom).toBe('82px');
  expect(sheet.style.right).toBe('40px');
  expect(button.getAttribute('aria-expanded')).toBe('true');
  view.update({ready:true,paused:false,position:1000});vi.advanceTimersByTime(10000);
  expect(sheet.hidden).toBe(false);
  const escape=new document.defaultView.Event('keydown');Object.assign(escape,{key:'Escape'});document.dispatchEvent(escape);
  expect(sheet.hidden).toBe(true);expect(button.getAttribute('aria-expanded')).toBe('false');
});
it('subtitle adjustment sends exact timing, style and reset commands without dismissing',()=>{
  vi.useFakeTimers();const {document}=parseHTML('<html><body></body></html>');const send=vi.fn();
  const view=createOverlayView(document,send);view.update({subtitleDelay:500,play:{subs:{font:'device',size:100,pos:7,color:'ffffff',edge:'shadow',box:'none',force:false}}});view.open.subtitles();
  const click=(label)=>[...view.root.querySelectorAll('button')].find(b=>b.textContent===label).click();
  click('الضبط');click('أبكر 0.5');expect(send).toHaveBeenLastCalledWith({name:'subtitle-delay',value:0});
  click('داكنة');expect(send).toHaveBeenLastCalledWith({name:'set',value:{id:'subs.box',value:'dark'}});
  click('بشكلي');expect(send).toHaveBeenLastCalledWith({name:'set',value:{id:'subs.force',value:true}});
  click('تصفير التوقيت');expect(send).toHaveBeenLastCalledWith({name:'subtitle-delay',value:0});
  expect(view.root.querySelector('.pp-sheet').hidden).toBe(false);
});

it('keeps the quality dialog inside a small window and sends selected source and speed',()=>{
  vi.useFakeTimers();const {document}=parseHTML('<html><body></body></html>');const send=vi.fn();const view=createOverlayView(document,send);
  view.root.getBoundingClientRect=()=>({left:0,top:0,width:800,height:600});
  const quality=view.root.querySelector('[data-action="quality"]');quality.getBoundingClientRect=()=>({left:10,right:50,top:520});
  view.update({sources:[{id:'hq',label:'1080p'}]});view.open.quality();const sheet=view.root.querySelector('.pp-sheet');
  expect(sheet.style.right).toBe('12px');expect(sheet.style.bottom).toBe('92px');
  [...sheet.querySelectorAll('button')].find(b=>b.textContent==='1080p').click();expect(send).toHaveBeenLastCalledWith({name:'source',value:'hq'});expect(sheet.hidden).toBe(true);
  view.open.speed();[...sheet.querySelectorAll('.pp-wheel__row')].find(b=>b.textContent==='1.5×').click();expect(send).toHaveBeenLastCalledWith({name:'speed',value:1.5});expect(sheet.hidden).toBe(false);
  view.open.subtitles();view.root.querySelector('.pp-scrim').click();expect(sheet.hidden).toBe(true);
});

it('F11 in the focused transparent Windows player routes fullscreen to the native host',()=>{
  vi.useFakeTimers();
  const {document}=parseHTML('<html><body></body></html>');
  const send=vi.fn();
  createOverlayView(document,send);
  const event=new document.defaultView.Event('keydown',{cancelable:true});
  Object.assign(event,{key:'F11'});
  document.dispatchEvent(event);
  expect(event.defaultPrevented).toBe(true);
  expect(send).toHaveBeenCalledWith({name:'fullscreen'});
});

it('native Windows overlay keeps actual room avatars and preparation status visible above MPV',()=>{
  const {view}=fixture();
  const people=[
    {userId:'host',name:'مشعل',avatarKey:'https://example.org/a.png',state:'ready',host:true},
    {userId:'friend',name:'صديق',avatarKey:null,state:'preparing'},
    {userId:'third',name:'ثالث',avatarKey:'file:///unsafe',state:'failed'},
    {userId:'fourth',name:'رابع',avatarKey:null,state:'ready'},
  ];
  view.update({people,ready:true,paused:false});
  const strip=view.root.querySelector('.pp-people');
  expect(strip.hidden).toBe(false);
  expect(strip.parentElement).toBe(view.root); // outside the auto-hiding pp-controls
  expect(strip.getAttribute('aria-label')).toContain('4');
  expect(strip.querySelectorAll('.pp-person')).toHaveLength(3);
  expect(strip.querySelector('img')?.getAttribute('src')).toBe('https://example.org/a.png');
  expect(strip.querySelector('.pp-person.is-busy')).not.toBeNull();
  expect(strip.querySelector('.pp-person.is-failed')).not.toBeNull();
  expect(strip.querySelector('.pp-person-more')?.textContent).toBe('+1');
  const before=strip.querySelector('img');
  view.update({position:15000,people:[...people]});
  expect(strip.querySelector('img')).toBe(before);
  view.update({people:[]});
  expect(strip.hidden).toBe(true);
});

it('desktop provides audio track menu and advanced settings instead of hiding existing controls',()=>{
  vi.useFakeTimers();
  const {document}=parseHTML('<html><body></body></html>');
  const send=vi.fn();
  const view=createOverlayView(document,send);
  view.update({audio:[{id:1,label:'العربية',lang:'ar'},{id:2,label:'الإنجليزية',lang:'en'}]});
  const audio=view.root.querySelector('[data-action="audio"].pp-desk');
  expect(audio).not.toBeNull();
  expect(audio.hidden).toBe(false);
  // بجانب الترجمة مباشرة كما في الـAPK
  expect(audio.previousElementSibling.dataset.action).toBe('subtitles');
  audio.click();
  const sheet=view.root.querySelector('.pp-sheet');
  expect(sheet.dataset.kind).toBe('audio');
  [...sheet.querySelectorAll('button')].find(b=>b.textContent.includes('الإنجليزية')).click();
  // ومعها أين تُحفظ: «لهذا العمل» ما لم يختر «دائمًا»
  expect(send).toHaveBeenCalledWith({name:'audio-select',value:{id:2,scope:'work'}});
  // مسار واحد يبقى ظاهرًا (يُعرف به لغة الصوت) ولا يتكرر في «المزيد»
  view.update({audio:[{id:1,label:'jpn',lang:'jpn'}]});
  expect(audio.hidden).toBe(false);
  view.open.more();
  expect([...view.root.querySelector('.pp-sheet').querySelectorAll('button')].some(b=>b.textContent.includes('jpn'))).toBe(false);
  // «الإعدادات المتقدمة» حُذفت (قرار المالك): لا شاشة منفصلة؛ الترجمة الإضافية في لوحة الترجمة
  expect(view.root.querySelector('.pp-sheet').textContent).not.toContain('الإعدادات المتقدمة');
});

it('keeps server buttons mounted during cloned progress snapshots so scrolling and clicks survive',()=>{
 const {view}=fixture();const routes=[{id:'r',state:'READY',sourceName:'Torrentio',quality:2160,candidates:['c']}];
 view.update({ready:true,candidate:'other',routes,routesDone:true});view.open.servers();
 const body=view.root.querySelector('.pp-sheet__body'),button=body.querySelector('.pp-route');body.scrollTop=320;
 view.update({position:1000,routes:structuredClone(routes),candidate:'other',ready:true});
 expect(body.querySelector('.pp-route')).toBe(button);expect(body.scrollTop).toBe(320);
});
it('keeps subtitle adjustment buttons mounted across transport snapshots',()=>{
 const {view}=fixture();const tracks=[{id:1,label:'العربية',selected:true}];view.update({subtitles:tracks,subtitleDelay:0});view.open.subtitles();
 [...view.root.querySelectorAll('button')].find(b=>b.textContent==='الضبط').click();
 const before=[...view.root.querySelectorAll('button')].find(b=>b.textContent==='أتأخر 0.5');
 view.update({position:1000,subtitles:structuredClone(tracks),subtitleDelay:0});
 expect([...view.root.querySelectorAll('button')].find(b=>b.textContent==='أتأخر 0.5')).toBe(before);
});

it('network metrics are a normal part of the player, independent of the diagnostics toggle (owner, 14 Nov)',()=>{
 vi.spyOn(diagnosticsUi,'visible').mockReturnValue(false);
 const {view,send}=fixture();
 const net={openAt:0,stages:{'engine-start':300,downloading:2100,'player-start':2600,ready:3900},torrentBps:1750000,peers:58,seeds:45,aheadMs:41000,inputBps:1690000,videoBps:4200000,videoHeight:1080};
 view.update({ready:true,paused:true,net,serverCode:'TR',skipStatus:'المقدمة 1:30–3:00'});
 view.open.more();
 const more=view.root.querySelector('.pp-sheet');
 // ملء الصورة هنا لا في الشريط العلوي (docs/brand/player): أعلاه الأصدقاء وملء الشاشة والمزيد وحدها
 expect([...more.querySelectorAll('.pp-row-item strong')].map(n=>n.textContent)).toEqual(['تخطي المقدمة والنهاية','الشبكة','ملء الصورة','مؤقت النوم']);
 [...more.querySelectorAll('button')].find(b=>b.textContent.includes('الشبكة')).click();
 const sheet=view.root.querySelector('.pp-sheet');
 expect(sheet.dataset.kind).toBe('network');
 const rows=Object.fromEntries([...sheet.querySelectorAll('.pp-metric')].map(r=>[r.querySelector('span').textContent,r.querySelector('b').textContent]));
 expect(rows['تجهيز التورنت']).toBe('1800 ms');
 expect(rows['جاهز أمامك']).toBe('41 ثانية');
 expect(rows['مشاركون متصلون']).toBe('58 (زارعون 45)');
 expect(rows['تحميل التورنت']).toBe('14.0 Mbps');
 expect(rows['الفيديو']).toBe('1080p · 4.2 Mbps');
 expect(rows['السيرفر']).toBe('TR');
 expect(sheet.querySelector('.pp-metric--bad span').textContent).toBe('تجهيز التورنت');
 // شريحة القياس فوق الفيديو تُفعّل من اللوحة وتبقى بعد الإغلاق
 expect(view.root.querySelector('.pp-netchip').hidden).toBe(true);
 [...sheet.querySelectorAll('button')].find(b=>b.textContent.includes('إظهار القياس فوق الفيديو')).click();
 expect(view.root.querySelector('.pp-netchip').hidden).toBe(false);
 view.closeSheet();view.update({position:1000});
 expect(view.root.querySelector('.pp-netchip').textContent).toContain('58 مشارك');
 expect(send).not.toHaveBeenCalledWith({name:'settings'});

});

it('extra subtitles load from an https link inside the subtitles popover, like the APK',()=>{
 const {view,send}=fixture();view.update({subtitles:[]});view.open.subtitles();
 [...view.root.querySelectorAll('button')].find(b=>b.textContent==='أضف ترجمة برابط').click();
 const form=view.root.querySelector('.pp-url'),input=form.querySelector('input');
 input.value='https://example.com/a.srt';form.onsubmit({preventDefault(){}});
 expect(send).toHaveBeenCalledWith({name:'subtitle-load',value:'https://example.com/a.srt'});
});

it('شاشة التحميل كالـAPK: الشعار يمتلئ من اليسار بقدر التقدم ثم تتلاشى عند أول إطار',()=>{
  const {view}=fixture();
  view.update({ready:false,title:'Frieren',art:{backdrop:'https://img/bg.jpg',logo:'https://img/logo.png'},loadProgress:.4,loadEpoch:1});
  const stage=view.root.querySelector('.pp-stage');
  expect(stage.hidden).toBe(false);expect(stage.classList.contains('pp-stage--startup')).toBe(true);
  expect(view.root.querySelector('.pp-stage__bg').getAttribute('src')).toBe('https://img/bg.jpg');
  expect(view.root.querySelector('.pp-stage__fill').style.clipPath).toBe('inset(0 60% 0 0)');
  expect(view.root.querySelector('.pp-spinner').hidden).toBe(true);
  view.update({loadProgress:.2});
  expect(view.root.querySelector('.pp-stage__fill').style.clipPath).toBe('inset(0 60% 0 0)');
  view.update({ready:true,paused:false});
  expect(stage.classList.contains('pp-stage--out')).toBe(true);
  vi.advanceTimersByTime(320);expect(stage.hidden).toBe(true);
});
it('بلا شعار: الاسم بعد نصف ثانية لا فورًا، والروابط غير الآمنة لا تُحمَّل',()=>{
  const {view}=fixture();
  view.update({ready:false,title:'Blue Lock',art:{backdrop:'http://img/bg.jpg',logo:null}});
  const name=view.root.querySelector('.pp-stage__name');
  expect(name.hidden).toBe(true);vi.advanceTimersByTime(520);expect(name.hidden).toBe(false);
  expect(name.textContent).toBe('Blue Lock');
  expect(view.root.querySelector('.pp-stage__bg').getAttribute('src')).toBeNull();
});
it('التوقف أثناء المشاهدة: بعد 450ms فقط، والشعار كامل يومض، والخطأ يخفي الشاشة ليظهر زر الإعادة',()=>{
  const {view}=fixture();
  view.update({ready:true,paused:false,buffering:false,title:'X'});
  const stage=view.root.querySelector('.pp-stage');
  view.update({buffering:true});vi.advanceTimersByTime(300);expect(stage.hidden).toBe(true);
  vi.advanceTimersByTime(200);expect(stage.hidden).toBe(false);expect(stage.classList.contains('pp-stage--stalled')).toBe(true);
  expect(view.root.querySelector('.pp-stage__fill').style.clipPath).toBe('inset(0 0% 0 0)');
  view.update({ready:false,buffering:false,status:{text:'تعذّر',error:true}});
  expect(stage.hidden).toBe(true);expect(view.root.querySelector('.pp-retry').hidden).toBe(false);
});

it('لا ينتقل ويندوز للحلقة التالية عند EOF مبكر ولو تغيّرت المدة إلى موضع الانقطاع',()=>{
 const {view,send}=fixture();
 const card=view.root.querySelector('.pp-next');
 view.update({ready:true,episode:3,total:12,position:228000,duration:1440000,ended:false});
 view.update({duration:228000,ended:true});
 expect(card.hidden).toBe(true);
 vi.advanceTimersByTime(20000);
 expect(send).not.toHaveBeenCalledWith({name:'episode',value:4});
});

it('يلغي الانتقال التلقائي عند تعطل المصدر أثناء العدّاد',()=>{
 const {view,send}=fixture();
 const card=view.root.querySelector('.pp-next');
 view.update({ready:true,episode:3,total:12,position:1439500,duration:1440000,ended:false});
 view.update({ended:true});
 expect(card.hidden).toBe(false);
 view.update({status:{error:true,text:'انقطع المصدر'}});
 vi.advanceTimersByTime(20000);
 expect(card.hidden).toBe(true);
 expect(send).not.toHaveBeenCalledWith({name:'episode',value:4});
});

it('auto-next like the APK: countdown card at the end, plays the next episode, cancel and settings work',()=>{
 const {view,send}=fixture();
 view.update({ready:true,paused:false,episode:3,total:12,position:1439500,duration:1440000,ended:false});
 view.update({ended:true});
 const card=view.root.querySelector('.pp-next');
 expect(card.hidden).toBe(false);
 expect(card.textContent).toContain('الحلقة 4');
 expect(card.textContent).toContain('الحلقة التالية خلال 10');
 vi.advanceTimersByTime(10000);
 expect(send).toHaveBeenCalledWith({name:'episode',value:4});
 expect(card.hidden).toBe(true);
 // إلغاء
 send.mockClear();view.update({ended:false,episode:4});view.update({ended:true});
 [...card.querySelectorAll('button')].find(b=>b.textContent==='إلغاء').click();
 vi.advanceTimersByTime(20000);
 expect(send).not.toHaveBeenCalledWith({name:'episode',value:5});
 // الإعداد من «المزيد»: إيقاف ⇒ لا بطاقة
 view.update({play:{next:10,intro:'ask',outro:'ask'}});view.open.more();
 const press=t=>[...view.root.querySelectorAll('.pp-sheet button')].find(b=>b.textContent.includes(t)).click();
 press('إيقاف');
 expect(send).toHaveBeenCalledWith({name:'set',value:{id:'play.next',value:'0'}});
 expect(view.root.querySelector('.pp-sheet .pp-words .is-on').textContent).toBe('إيقاف');
 view.closeSheet();view.update({ended:false});view.update({ended:true});
 expect(card.hidden).toBe(true);
});

it('auto-next never fires in a watch-together room, for a movie, or on the last episode',()=>{
 for(const s of [{together:true,episode:1,total:3},{movie:true,episode:1,total:1},{episode:3,total:3}]){
  const {view,send}=fixture();view.update({ready:true,...s,ended:false});view.update({ended:true});
  expect(view.root.querySelector('.pp-next').hidden).toBe(true);vi.advanceTimersByTime(20000);
  expect(send).not.toHaveBeenCalledWith(expect.objectContaining({name:'episode'}));
 }
});

it('recommend popover: «الجميع» then friends, sends and confirms (PlayerActivity.pickFriend)',()=>{
 const {view,send}=fixture();
 view.update({ready:true,episode:5,total:12,canRecommend:true,friends:[{userId:'u2',displayName:'سارة'}]});
 view.open.more();
 [...view.root.querySelectorAll('.pp-sheet button')].find(b=>b.textContent.includes('رشّح الحلقة لصديق')).click();
 const sheet=view.root.querySelector('.pp-sheet');
 expect(sheet.dataset.kind).toBe('recommend');
 expect([...sheet.querySelectorAll('.pp-row-item strong')].map(n=>n.textContent)).toEqual(['الجميع','سارة']);
 [...sheet.querySelectorAll('button')].find(b=>b.textContent.includes('سارة')).click();
 expect(send).toHaveBeenCalledWith({name:'recommend',value:'u2'});
 expect(view.root.querySelector('.pp-toast').textContent).toBe('انرسلت لـ سارة');
 view.update({canRecommend:false});view.open.more();
 expect(view.root.querySelector('.pp-sheet').textContent).not.toContain('رشّح');
});
it('لوحة الغرفة داخل المشغّل كالـAPK: الأعضاء ومن لم يدخل والديلاي والأوضاع، والموضع يتحدث دون إعادة بناء الأزرار',()=>{
  const {view,send}=fixture();
  const room={mode:'sync',host:true,status:'live',label:'ONE PIECE — الحلقة 1',pending:[{userId:'u3',name:'صديق ثالث',avatarKey:null}],
    members:[{userId:'u1',name:'مضيف',state:'playing',host:true,me:true,source:'Torrentio',posMs:3000,driftMs:null,sameVersion:null},
      {userId:'u2',name:'صديق',state:'preparing',host:false,me:false,source:null,posMs:null,driftMs:40,sameVersion:false}]};
  view.update({ready:true,together:true,videoOffsetMs:0,room});
  view.root.querySelector('[data-action="users"]').click();
  const sheet=view.root.querySelector('.pp-sheet--room');
  expect(sheet).toBeTruthy();expect(send).not.toHaveBeenCalledWith({name:'room'});
  expect(sheet.querySelector('.pp-sheet__head strong').textContent).toBe('مشاهدة معًا · متزامنة');
  const text=sheet.textContent;
  for(const s of ['أنت','Torrentio','0:03','المضيف','نسخة مختلفة','فرق 40ms','صديق ثالث · لم يدخل بعد','ديلاي فيديوي','حوّلها منفصلة','اطلع من الغرفة'])expect(text).toContain(s);
  const leave=[...sheet.querySelectorAll('.pp-room__btn')].find(b=>b.textContent==='اطلع من الغرفة');
  view.update({room:{...room,members:room.members.map(m=>m.userId==='u1'?{...m,posMs:4000}:m)}});
  expect(sheet.textContent).toContain('0:04');
  expect([...sheet.querySelectorAll('.pp-room__btn')].includes(leave)).toBe(true); // نفس الزر، لم يُستبدل
  [...sheet.querySelectorAll('.pp-room__btn')].find(b=>b.textContent==='حوّلها منفصلة').click();
  expect(send).toHaveBeenCalledWith({name:'room-mode',value:'free'});
  leave.click();expect(send).toHaveBeenCalledWith({name:'room-leave'});
});
it('بلا غرفة: زر الأصدقاء يفتح الدعوة كما هو',()=>{
  const {view,send}=fixture();view.update({ready:true});
  view.root.querySelector('[data-action="users"]').click();
  expect(send).toHaveBeenCalledWith({name:'room'});
});

it('تشخيص البدء في ويندوز: من الضغط، ومُسخَّن أو بارد، ومراحل المحرك بزمنها وما قبل الضغط', () => {
  const text = diagnosticText({ tapAt: 1000, openAt: 1400, stages: { 'player-start': 2600, 'player-ipc-ready': 2700, ready: 5600, 'playback-advancing': 5900 }, trace: [
    { stage: 'engine-ready', ms: 900 }, { stage: 'prewarm-edges', ms: 4000 }, { stage: 'source-selected', ms: 6000, mode: 'prewarmed' },
    { stage: 'range-first-byte', ms: 6450, mode: 'torrent', waitMs: 420 },
  ] });
  expect(text).toContain('البدء: مُسخَّن (بدأ قبل الضغط)');
  expect(text).toContain('من الضغط حتى بدء الخدمة: 0.40 ث');
  // جاهزية IPC ليست أول صورة (عينة المالك 0.4.90: «أول صورة» 0.15 ث وأول إطار مفكوك 10.30 ث)
  expect(text).toContain('حتى جاهزية المشغّل (IPC): 3.10 ث');
  expect(text).toContain('حتى أول إطار مفكوك: 6.00 ث');
  expect(text).toContain('حتى تقدّم التشغيل: 6.30 ث');
  expect(text).toContain('أول صورة معروضة على الشاشة: غير مقاسة');
  expect(text).not.toContain('حتى أول صورة: 3.10 ث');
  expect(text).toContain('engine-ready  قبل الضغط 5.10 ث');
  expect(text).toContain('range-first-byte  +0.45 ث  (torrent · انتظار 420ms)');
  expect(diagnosticText({ trace: [{ stage: 'source-selected', ms: 0, mode: 'cold' }] })).toContain('البدء: بارد (بلا تسخين)');
});

it('DeepTrace في نص التشخيص: كيف وصلت Metadata، وعلى ماذا انتظر كل طلب مرتبًا من الأكبر', () => {
  const text = diagnosticText({ tapAt: 0, openAt: 0, stages: {}, trace: [
    { stage: 'source-selected', ms: 0, mode: 'cold' },
    { stage: 'engine-metadata', ms: 28500, mode: 'cold', detail: { peerKnownMs: 900, peerConnectedMs: 21000, metadataMs: 28400, trackerReplies: 3, trackerPeers: 40, dhtReplies: 1, dhtPeers: 12, trackerErrors: 2 } },
    { stage: 'range-wait', ms: 41000, detail: { requestId: 1, piece: 3, totalMs: 12222, notRequestedMs: 509, requestedMs: 11000, diskWriteMs: 713 } },
  ] });
  expect(text).toContain('engine-metadata  +28.50 ث  (cold · أول مشارك معروف 900ms، أول اتصال 21000ms، Metadata 28400ms، متتبع 3 رد/40 مشارك، DHT 1/12، أخطاء متتبع 2)');
  expect(text).toContain('طلب 1 القطعة 3: 12222ms = طُلبت ولم تصل 11000ms + كتابة القرص 713ms + لم تُطلب الكتلة 509ms');
});

it('بصمة البناء أول التقرير: إصدار التطبيق وقناته وبناؤه والـcommit، وما بُني معه المحرك المحمَّل فعلًا', () => {
  const text = diagnosticText({ app: { version: '0.4.91', channel: 'debug', build: 91, sourceSha: 'b54b5495aabbccdd' }, trace: [
    { stage: 'engine-build', ms: 10, detail: { patched: 1, readHints: 1, stallCapMs: 1000, hedgeMs: 750, earlyReadMb: 32, reconnectS: 2, criticalPieces: 2 } },
  ] });
  expect(text).toContain('البناء: 0.4.91 · debug · 91 · b54b5495aabb');
  expect(text).toContain('المحرك المحمَّل: رقع libtorrent نعم (سقف التعليق 1000ms، التحوّط 750ms) · تلميح القراءة نعم · قراءة مبكرة 32MB · إعادة اتصال 2 ث · قطع حرجة 2');
  expect(diagnosticText({})).toContain('المحرك المحمَّل: غير معروف');
});

it('الشريط بثلاث طبقات: الجاهز على القرص تحت تخزين المشغّل، وسطر «جاهز على القرص» في الشبكة', () => {
  const { view } = fixture();
  view.update({ ready: true, paused: true, position: 60000, duration: 1440000, bufferedMs: 120000, diskMs: 780000, net: { openAt: 0, stages: { 'engine-start': 10 }, peers: 20, diskAheadMs: 720000 } });
  const width = (cls) => view.root.querySelector(cls).style.width;
  expect(width('.pp-buffered')).toBe(`${(120000 / 1440000) * 100}%`);
  expect(width('.pp-disk')).toBe(`${(780000 / 1440000) * 100}%`);
  view.open.more();
  [...view.root.querySelectorAll('.pp-sheet button')].find((b) => b.textContent.includes('الشبكة')).click();
  const rows = Object.fromEntries([...view.root.querySelectorAll('.pp-sheet .pp-metric')].map((r) => [r.querySelector('span').textContent, r.querySelector('b').textContent]));
  expect(rows['جاهز على القرص']).toBe('12 د 0 ث');
});
// طلب المالك (4 ديسمبر 2026): التشغيل والإيقاف يتحوّل شكلًا لا يتبدّل — رسم واحد يبقى، وشكله وحده يتغير
it('زر التشغيل يبقى رسمًا واحدًا ويتحوّل شكله بين المثلث وعمودي الإيقاف',()=>{
  const {view}=fixture();
  view.update({ready:true,paused:true});
  const btn=view.root.querySelector('.pp-play');
  const svg=btn.querySelector('svg.pp-morph');
  const shape=()=>[...svg.querySelectorAll('path')].map((p)=>p.getAttribute('d'));
  expect(shape()).toEqual(PLAY_MORPH.play);
  expect(btn.getAttribute('aria-label')).toBe('تشغيل');
  view.update({paused:false});
  expect(btn.querySelector('svg.pp-morph')).toBe(svg); // نفس العقدة: الانتقال يعمل، لا استبدال
  expect(shape()).toEqual(PLAY_MORPH.pause);
  expect(btn.getAttribute('aria-label')).toBe('إيقاف مؤقت');
  view.update({paused:true});
  expect(shape()).toEqual(PLAY_MORPH.play);
});

describe('شكل المشغّل المعتمد (docs/brand/player، المالك 1 يناير 2027: «يطابق أحدث الصور»)', () => {
  const words = (view) => [...view.root.querySelectorAll('.pp-sheet .pp-words button')].map((b) => b.textContent);
  it('كل أداة في الصف باسمها، وتبيضّ ما دامت ورقتها مفتوحة', () => {
    const { view } = fixture();
    view.update({ ready: true, paused: true, episode: 2, total: 12, audio: [{ id: 1, label: 'a', lang: 'ja' }] });
    expect([...view.root.querySelectorAll('.pp-row .pp-act:not([hidden]) > span')].map((n) => n.textContent)).toEqual(['السيرفرات', 'الحلقات', 'التالية', 'الجودة', 'الترجمة', 'المسارات', 'السرعة']);
    view.open.episodes(); expect(view.root.querySelector('[data-action="episodes"]').getAttribute('aria-expanded')).toBe('true');
    view.closeSheet(); expect(view.root.querySelector('[data-action="episodes"]').getAttribute('aria-expanded')).toBe('false');
  });
  it('الترجمة: اللغات وعدد مساراتها في عمود، وتبديل اللغة يعرض مساراتها وحدها بلا اختيار', () => {
    const { view, send } = fixture();
    view.update({ subtitles: [{ id: 1, label: 'من الفيديو', lang: 'ar', selected: true }, { id: 2, label: 'ترجمة المجتمع', lang: 'ar' }, { id: 3, label: 'English SDH', lang: 'en' }] });
    view.open.subtitles();
    const tracks = () => [...view.root.querySelectorAll('.pp-tracks strong')].map((n) => n.textContent), langs = [...view.root.querySelectorAll('.pp-langs button')];
    expect(langs.map((n) => n.textContent)).toEqual(['العربية2', 'الإنجليزية1', 'إيقاف']);
    expect(tracks()).toEqual(['من الفيديو', 'ترجمة المجتمع']);
    langs[1].click(); expect([tracks(), send.mock.calls.length]).toEqual([['English SDH'], 0]);
    view.root.querySelector('.pp-tracks button').click();
    expect(send).toHaveBeenLastCalledWith({ name: 'subtitle-select', value: { id: 3, scope: 'work' } });
  });
  it('الضبط يحمل خيارات الترجمة كلها، لا أقل', () => {
    const { view } = fixture();
    view.update({ subtitles: [], play: { subs: { font: 'plex', size: 100, pos: 7, color: 'ffffff', edge: 'shadow', box: 'none', force: false } } });
    view.open.subtitles(); [...view.root.querySelectorAll('button')].find((b) => b.textContent === 'الضبط').click();
    expect([...view.root.querySelectorAll('.pp-block h3')].map((n) => n.textContent)).toEqual(['التوقيت', 'الحجم', 'الارتفاع', 'الخط', 'اللون', 'الحد', 'الخلفية', 'ترجمات الأنمي المزخرفة']);
    for (const one of ['واضح', 'نسخ عريق', 'عريض', 'أصفر', 'حد أسود', 'سوداء', 'بشكلي', 'أكبر', 'ارفع']) expect(words(view)).toContain(one);
  });
  it('الحلقات بصورها وأسمائها حين تصل، وعلى دفعات من مئة، والحالية معلّمة', () => {
    const { view, send } = fixture();
    view.update({ ready: true, paused: true, episode: 205, total: 1100 }); view.open.episodes();
    expect(send).toHaveBeenCalledWith({ name: 'episodes-open' });
    const rows = () => [...view.root.querySelectorAll('.pp-ep')];
    expect([rows().length, rows()[0].querySelector('b').textContent, view.root.querySelector('.pp-ep.is-on b').textContent]).toEqual([100, '201', '205']);
    view.update({ episodeArt: { 205: { title: 'الاسم', image: 'https://img/205.jpg' }, 206: { title: null, image: 'http://img/x.jpg' } } });
    expect(view.root.querySelector('.pp-ep.is-on strong').textContent).toBe('الاسم');
    expect(rows().map((r) => r.querySelector('img')?.getAttribute('src')).filter(Boolean)).toEqual(['https://img/205.jpg']);
    rows()[7].click(); expect(send).toHaveBeenLastCalledWith({ name: 'episode', value: 208 });
  });
  it('الوقت الباقي يمين الشريط، والمقدمة والنهاية مقطوعتان منه', () => {
    const { view } = fixture();
    view.update({ ready: true, paused: true, position: 758_000, duration: 1_420_000, cuts: [85_000, 185_000, 1_419_999] });
    expect([...view.root.querySelectorAll('.pp-line .pp-time')].map((n) => n.textContent)).toEqual(['12:38', '-11:02']);
    expect(view.root.querySelector('.pp-track').style.maskImage.match(/transparent/g).length).toBe(4);
  });
  it('عجلة السرعة: سهم أو لفّة خطوة واحدة، وداخل غرفة متزامنة لا تتحرك', () => {
    const { document, view, send } = fixture(), key = (k) => { const e = new document.defaultView.Event('keydown', { cancelable: true }); Object.assign(e, { key: k }); return e; };
    view.update({ ready: true, paused: true, speed: 1 }); view.open.speed(); send.mockClear();
    view.root.querySelector('.pp-wheel').dispatchEvent(key('ArrowDown'));
    expect(send.mock.calls).toEqual([[{ name: 'speed', value: 1.25 }]]);
    view.closeSheet(); view.update({ synced: true, speed: 1 }); view.open.speed(); send.mockClear();
    view.root.querySelector('.pp-wheel').dispatchEvent(key('ArrowDown')); expect(send).not.toHaveBeenCalled();
  });
});
it('نافذة بلا حافة: أزرارها في المشغّل تعمل، وفراغ الشريط يسحبها، وتختفي في ملء الشاشة وفي نافذة لها شريطها',()=>{
  const {document,view,send}=fixture(),box=view.root.querySelector('.win-buttons'),top=box.parentNode;
  view.update({ready:true,paused:false});expect(box.hidden).toBe(true);
  view.update({frame:{maximized:false},fullscreen:false});expect(box.hidden).toBe(false);
  send.mockClear();
  box.querySelector('[data-window="close"]').click();
  const fire=(target,type)=>{const e=new document.defaultView.Event(type,{bubbles:true});Object.defineProperty(e,'button',{value:0});target.dispatchEvent(e);};
  fire(box.querySelector('[data-window="minimize"]'),'pointerdown');fire(top,'pointerdown');fire(top,'pointerup');
  const told=send.mock.calls.map(([m])=>m).filter(m=>m.name==='window').map(m=>m.value);
  expect(told).toEqual(['close','drag-start','drag-end']);
  view.update({frame:{maximized:true}});expect(box.querySelector('[data-window="maximize"]').getAttribute('aria-label')).toBe('استعادة الحجم');
  view.update({fullscreen:true});expect(box.hidden).toBe(true);
});
