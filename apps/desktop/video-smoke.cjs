// Explicit local CLI smoke mode only. Real Electron HWND, compiled host, MPV,
// production renderer controls and IPC; only owned fixture transport is replaced.
const assert=require('node:assert/strict');
const http=require('node:http');
const https=require('node:https');
const dns=require('node:dns/promises');
const fs=require('node:fs/promises');
const path=require('node:path');
const os=require('node:os');
const {nativeWindowId}=require('./video-host.cjs');
async function until(fn,timeout=30000){const end=Date.now()+timeout;while(Date.now()<end){const value=await fn();if(value)return value;await new Promise(r=>setTimeout(r,80));}throw new Error('انتهت مهلة إثبات الفيديو المدمج');}
async function runEmbeddedVideoSmoke({window,videoHost,playerOverlay,native,fixture,reportPath,setServices,publish}) {
  const report={platform:process.platform,realMpv:true,realElectron:true,realEmbeddedChild:false,resized:false,rendererControls:false,cleanup:false};
  const dir=await fs.mkdtemp(path.join(os.tmpdir(),'vantara-embedded-proof-'));
  const {screen,desktopCapturer}=require('electron');
  const clip=await fs.readFile(fixture),srt=Buffer.from('1\n00:00:00,000 --> 00:00:03,000\nترجمة عربية مؤلفة للتحقق\n');
  const server=http.createServer((req,res)=>{
    const body=req.url.endsWith('.srt')?srt:clip,range=/^bytes=(\d+)-(\d*)$/.exec(req.headers.range??'');
    const start=range?Number(range[1]):0,end=range&&range[2]?Math.min(Number(range[2]),body.length-1):body.length-1;
    if(start>=body.length){res.writeHead(416);return res.end();}
    res.writeHead(range?206:200,{'content-type':req.url.endsWith('.srt')?'text/plain; charset=utf-8':'video/mp4','content-length':end-start+1,...(range?{'content-range':`bytes ${start}-${end}/${body.length}`}:{})});res.end(body.subarray(start,end+1));
  });await new Promise(r=>server.listen(0,'127.0.0.1',r));
  const previousDNS=dns.lookup,previousRequest=https.request;
  dns.lookup=async(host,opts)=>host==='owned.example.com'?[{address:'93.184.216.34',family:4}]:previousDNS(host,opts);
  https.request=(url,opts,callback)=>new URL(url).hostname==='owned.example.com'?http.request(`http://127.0.0.1:${server.address().port}${new URL(url).pathname}`,{method:opts.method,headers:opts.headers,signal:opts.signal},callback):previousRequest(url,opts,callback);
  const {createDesktopServices}=await import('./src/services.mjs'),events=[];
  const services=createDesktopServices({userData:dir,binaries:{mpv:path.join(native,'mpv.exe'),rqbit:path.join(native,'rqbit.exe')},videoHost,inputConf:path.join(__dirname,'native-host/input.conf'),onEvent:event=>{events.push(event);publish(event);}});
  await setServices(services);
  try{
    await window.loadURL('vantara://app/desktop/video-smoke.html');window.show();window.focus();
    report.stage='renderer-ready';await until(()=>window.webContents.executeJavaScript('window.VantaraVideoSmokeReady===true'));
    report.stage='start-playback';await services.startPlayback({session:'embedded-proof',candidate:{url:'https://owned.example.com/owned.mp4'},title:'فيديو VANTARA المؤلف',pause:true});
    report.stage='first-frame';await until(()=>events.some(e=>e.type==='playback/ready'&&e.embedded));
    report.stage='seek-preview';
    const preview=await services.previewFrame({session:'embedded-proof',positionMs:0});
    assert.equal(preview.available,true,'MPV must extract a seek preview from the fixture');
    assert.ok(Buffer.from(preview.src.split(',')[1],'base64').subarray(0,3).equals(Buffer.from([0xff,0xd8,0xff])));
    report.seekPreview=true;
    report.stage='native-child';const parent=nativeWindowId(window.getNativeWindowHandle());
    let proof=await until(async()=>{const s=await videoHost.inspect();return s.children.some(c=>c.child&&c.parent===s.host&&/mpv/i.test(c.class))&&s.width>200&&s.height>100?s:false;});
    assert.equal(proof.parent,parent);report.realEmbeddedChild=true;report.initial=proof;
    report.stage='pause-controls';await window.webContents.executeJavaScript("document.querySelector('[data-action=\"pause\"]').click()");
    await until(()=>events.some(e=>e.type==='playback/pause'&&e.paused===false));
    report.stage='pause-controls';await window.webContents.executeJavaScript("document.querySelector('[data-action=\"pause\"]').click()");
    await until(()=>events.some(e=>e.type==='playback/pause'&&e.paused===true));
    await services.playbackCommand({session:'embedded-proof',command:'subtitle-load',value:{url:'https://owned.example.com/owned.srt',lang:'ar',label:'العربية'}});
    await until(()=>events.some(e=>e.type==='playback/subtitles'&&e.tracks.some(t=>t.lang==='ar'&&t.selected)));
    // Exercise the actual transparent overlay → main renderer → native MPV chain.
    report.stage='overlay-subtitles';const overlayWindow=await until(()=>playerOverlay?.window());
    await until(()=>overlayWindow.webContents.executeJavaScript('!!window.VantaraOverlayView'));
    await overlayWindow.webContents.executeJavaScript(`window.VantaraOverlayView.open.subtitles();[...document.querySelectorAll('button')].find(b=>b.textContent==='الضبط').click();`);
    await overlayWindow.webContents.executeJavaScript(`[...document.querySelectorAll('button')].find(b=>b.textContent==='أتأخر 0.5').click()`);
    await until(async()=>Math.abs((await services.inspectPlayback({session:'embedded-proof'})).subtitleDelay-.5)<.001);
    report.overlaySubtitleDelay=true;
    await overlayWindow.webContents.executeJavaScript('window.VantaraOverlayView.closeSheet()');
    report.stage='resize';const bounds=window.getBounds();window.setSize(bounds.width+160,bounds.height+100);
    proof=await until(async()=>{const s=await videoHost.inspect(),c=s.children.find(c=>/mpv/i.test(c.class));return s.width>report.initial.width&&s.height>report.initial.height&&c?.width===s.width&&c?.height===s.height?s:false;});
    report.resized=true;report.afterResize=proof;
    await window.webContents.executeJavaScript("const s=document.querySelector('[data-control=\"seek\"]');s.value='500';s.dispatchEvent(new Event('change'));document.querySelector('[data-action=\"fullscreen\"]').click()");
    await until(()=>events.some(e=>e.type==='playback/seek'&&e.position>=400));
    await until(()=>window.isFullScreen());report.fullscreen=true;
    const aligned=async()=>{
      const host=await videoHost.inspect(),content=window.getContentBounds(),overlay=overlayWindow.getBounds();
      const display=screen.getDisplayMatching(window.getBounds()),scale=display.scaleFactor;
      const child=host.children.find(c=>/mpv/i.test(c.class));
      const same=(a,b)=>Math.abs(a-b)<=1;
      report.lastBounds={host,content,overlay,fullscreen:window.isFullScreen(),shellFullscreen:host.shellFullscreen,menuBarVisible:window.isMenuBarVisible()};
      return host.shellFullscreen===window.isFullScreen()&&same(overlay.x,content.x)&&same(overlay.y,content.y)&&same(overlay.width,content.width)&&same(overlay.height,content.height)
        &&host.x===0&&host.y===0&&host.width===host.parentWidth&&host.height===host.parentHeight&&same(host.width,content.width*scale)&&same(host.height,content.height*scale)&&same(child?.width,host.width)&&same(child?.height,host.height)
        ?{host,content,overlay,display:display.bounds}:false;
    };
    report.stage='fullscreen-bounds';report.fullscreenBounds=await until(async()=>{
      const value=await aligned();if(!value)return false;
      return ['x','y','width','height'].every(key=>Math.abs(value.content[key]-value.display[key])<=1)?value:false;
    });
    overlayWindow.focus();await until(()=>overlayWindow.isFocused());
    const display=screen.getDisplayMatching(window.getBounds());
    const sources=await desktopCapturer.getSources({types:['screen'],thumbnailSize:{width:Math.round(display.size.width*display.scaleFactor),height:Math.round(display.size.height*display.scaleFactor)}});
    const capture=sources.find(source=>source.display_id===String(display.id));
    assert(capture&&!capture.thumbnail.isEmpty(),'Fullscreen desktop capture unavailable');
    await fs.writeFile(reportPath+'.fullscreen.png',capture.thumbnail.toPNG());
    const key=async(target,keyCode)=>{target.focus();await until(()=>target.isFocused());target.webContents.sendInputEvent({type:'keyDown',keyCode});target.webContents.sendInputEvent({type:'keyUp',keyCode});};
    report.stage='overlay-escape';await key(overlayWindow,'Escape');await until(()=>!window.isFullScreen());await until(aligned);report.overlayEscapeRestores=true;
    // نافذة بلا حافة: أزرارها في طبقة المشغّل، تختفي في ملء الشاشة وتعود، والنافذة ترجع إلى مكانها ومقاسها (طلب المالك، 1 يناير 2027)
    const same2=(a,b)=>['x','y','width','height'].every(k=>Math.abs(a[k]-b[k])<=2);
    const frameShown=()=>overlayWindow.webContents.executeJavaScript(`(()=>{const b=document.querySelector('.win-buttons [data-window="close"]');return !!b&&b.getBoundingClientRect().width>20;})()`);
    const ownFrame=process.platform==='win32',placed=window.getBounds();
    if(ownFrame){const inner=window.getContentBounds();assert(placed.height-inner.height<20,`Windows title bar still drawn: ${JSON.stringify({placed,inner})}`);}
    if(ownFrame)await until(frameShown);
    report.stage='main-f11';await key(window,'F11');await until(()=>window.isFullScreen());await until(aligned);report.mainF11=true;
    if(ownFrame)await until(async()=>!(await frameShown()));
    report.stage='overlay-f11';await key(overlayWindow,'F11');await until(()=>!window.isFullScreen());await until(aligned);report.overlayF11=true;
    if(ownFrame){report.stage='f11-restores-window';report.placed=placed;await until(()=>{report.restored=window.getBounds();return same2(report.restored,placed);});await until(frameShown);report.f11RestoresWindow=true;
      report.stage='maximize-button';await overlayWindow.webContents.executeJavaScript(`document.querySelector('.win-buttons [data-window="maximize"]').click()`);await until(()=>window.isMaximized());
      await key(window,'F11');await until(()=>window.isFullScreen());await key(window,'F11');await until(()=>!window.isFullScreen()&&window.isMaximized());report.f11KeepsMaximized=true;
      await overlayWindow.webContents.executeJavaScript(`document.querySelector('.win-buttons [data-window="maximize"]').click()`);await until(()=>!window.isMaximized()&&same2(window.getBounds(),placed));await until(aligned);report.maximizeRestores=true;}
    // Exercise mpv's own input.conf through its real IPC socket. Windows CI
    // synthetic OS injection could not focus the child HWND deterministically;
    // do NOT present this as a physical keyboard/hardware focus test.
    const actionsBefore=events.filter(e=>e.type==='playback/action').length;
    report.stage='mpv-binding-f11';
    await services.smokeMpvBinding({session:'embedded-proof',key:'F11'});
    await until(()=>events.some(e=>e.type==='playback/action'&&e.action==='fullscreen'));
    await until(()=>window.isFullScreen());await until(aligned);
    report.mpvMappedF11=true;
    report.stage='mpv-binding-escape';
    await services.smokeMpvBinding({session:'embedded-proof',key:'ESC'});
    await until(()=>events.filter(e=>e.type==='playback/action').length>=actionsBefore+2);
    await until(()=>!window.isFullScreen());await until(aligned);
    report.mpvMappedEscape=true;
    report.physicalNativeKeyboardVerified=false;
    assert(await window.webContents.executeJavaScript('!!document.querySelector(".desktop-player")'));
    report.rendererControls=true;report.arabicSubtitleSelected=true;
    // Production HTML room and controls must hide the actual child HWND, not just cover it with CSS.
    report.stage='room';await window.webContents.executeJavaScript('window.VantaraVideoSmoke.enterRoom()');
    await until(()=>window.webContents.executeJavaScript('!!document.querySelector(".pp-lobby .pl-choose-server")'));
    await until(async()=>!(await videoHost.inspect()).visible);report.sharedRoomRenderer=true;report.roomHidesNativeVideo=true;
    await fs.writeFile(reportPath+'.room.png',(await window.webContents.capturePage()).toPNG());
    await window.webContents.executeJavaScript('document.querySelector(".pl-choose-server").click()');
    await until(()=>window.webContents.executeJavaScript('!!document.querySelector(".an-pick.ss")'));
    assert.equal((await videoHost.inspect()).visible,false);report.sharedServerPicker=true;
    await window.webContents.executeJavaScript('document.querySelector(".an-pick-back").click();document.querySelector(".pp-lobby .pl-start").click()');
    await until(()=>window.webContents.executeJavaScript('!!document.querySelector(".pl-count")'));
    assert.equal((await videoHost.inspect()).visible,false);
    await until(async()=>{const gone=await window.webContents.executeJavaScript('document.querySelector(".pp-lobby").hidden');return gone&&(await videoHost.inspect()).visible;});report.sharedCountdown=true;
    await window.webContents.executeJavaScript('document.querySelector("[data-action=settings]").click()');
    await until(async()=>!(await videoHost.inspect()).visible);
    const roomCommands=await window.webContents.executeJavaScript('window.VantaraVideoSmoke.commands.length');
    await window.webContents.executeJavaScript('const t=document.querySelector("[data-control=video-offset]");t.value="0.5";t.dispatchEvent(new Event("change"));');
    assert.equal(await window.webContents.executeJavaScript('window.VantaraVideoSmoke.commands.length'),roomCommands);report.localVideoTiming=true;
    await window.webContents.executeJavaScript('document.querySelector("[data-action=settings-close]").click()');
    await window.webContents.executeJavaScript("document.querySelector('[data-action=\"close\"]').click()");
    await until(()=>!videoHost.snapshot().embedded&&events.some(e=>e.type==='playback/closed'));report.cleanup=true;
    assert(!events.some(e=>e.type==='playback/error'));
    report.stage='complete';report.transport='owned MP4/subtitle fixture; real HWND/video/renderer/IPC';
  }catch(error){report.error=error.message;throw error;}
  finally{report.nativeHost=videoHost.snapshot();report.playbackEvents=events.filter(e=>!['playback/progress','playback/state'].includes(e.type)).slice(-80).map(({type,stage,message,embedded})=>({type,stage,message,embedded}));await services.close();https.request=previousRequest;dns.lookup=previousDNS;server.closeAllConnections();await new Promise(r=>server.close(r));await fs.rm(dir,{recursive:true,force:true});await fs.writeFile(reportPath,JSON.stringify(report,null,2));}
  return report;
}
module.exports={runEmbeddedVideoSmoke};
