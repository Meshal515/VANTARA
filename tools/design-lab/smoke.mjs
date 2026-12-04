// Real browser smoke: no external requests, rendered app, and navigation controls.
import {chromium} from 'playwright';
import {pathToFileURL} from 'node:url';
import path from 'node:path';
const browser=await chromium.launch({headless:true,args:['--no-sandbox']});
try{
 const page=await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
 const errors=[],external=[];
 page.on('pageerror',e=>errors.push(e.message));
 await page.route('**/*',r=>{const u=r.request().url();if(/^https?:/.test(u)){external.push(u);return r.abort();}return r.continue();});
 await page.goto(pathToFileURL(path.resolve('design-lab-out/VANTARA-Design-Lab.html')).href);
 await page.waitForSelector('html[data-lab-ready="true"]',{timeout:30000});
 await page.waitForSelector('#home.active',{timeout:15000});
 const visible=async selector=>page.locator(selector).evaluate(e=>{const r=e.getBoundingClientRect(),s=getComputedStyle(e);const hit=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);return r.width>0&&r.height>0&&Number(s.opacity)>0&&s.visibility!=='hidden'&&(hit===e||e.contains(hit));});
 if(!await visible('#bottomNav'))throw Error('Navigation is not visibly rendered');
 await page.locator('#bottomNav [data-page="library"]').click();
 await page.waitForSelector('#library.active');
 await page.locator('#bottomNav [data-page="home"]').click();
 await page.waitForSelector('#home.active');
 await page.locator('#sectionSwitch').click();
 await page.locator('#secOpt-anime').click();
 await page.waitForFunction(()=>document.querySelector('.v35')?.dataset.section==='anime');
 if(external.length)throw Error('External requests: '+external.join(','));
 if(errors.length)throw Error('Browser errors: '+errors.join(' | '));
 console.log('Design Lab: shell, navigation, section switch and network isolation passed');
 await page.screenshot({path:'design-lab-out/mobile-smoke.png'});
}finally{await browser.close();}
