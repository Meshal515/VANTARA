#!/usr/bin/env node
/**
 * رسوم أعمال فانتارا التجريبية (apps/web/v35/demo): مشاهد أصلية يرسمها scenes.glsl، وأشكال وشعارات بمسارات مرسومة باليد
 * (figures.mjs وlogos.mjs). لا صورة ولا خط ولا توليد من خارج هذا المجلد.
 *
 *   node tools/demo-art/generate.mjs <مجلد الناتج> [تصفية بالاسم]      ثم logos: node tools/demo-art/generate-logos.mjs <مجلد>
 *   VANTARA_PLAYWRIGHT_MODULE مسار playwright. المقاسات النهائية: أغلفة الأبطال 480×720 وعريضها 1280×720، والباقي 320×480 و640×360.
 */
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
const { chromium } = await import(process.env.VANTARA_PLAYWRIGHT_MODULE);
const { JOBS } = await import('./works.mjs'); const out=process.argv[2]; const only=process.argv[3];
mkdirSync(out,{recursive:true});
const b=await chromium.launch({args:['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist']});
const p=await b.newPage(); p.on('console',m=>console.log('>',m.text())); p.on('pageerror',e=>console.log('!',e.message));
await p.setContent('<canvas id=c></canvas>');
await p.evaluate((src)=>{const T=128;const g=new OffscreenCanvas(T,T).getContext('webgl2',{preserveDrawingBuffer:true});
 const sh=(t,s)=>{const x=g.createShader(t);g.shaderSource(x,s);g.compileShader(x);if(!g.getShaderParameter(x,g.COMPILE_STATUS))console.log(g.getShaderInfoLog(x));return x;};
 const pr=g.createProgram();g.attachShader(pr,sh(g.VERTEX_SHADER,'#version 300 es\nin vec2 a;void main(){gl_Position=vec4(a,0,1);}'));g.attachShader(pr,sh(g.FRAGMENT_SHADER,src));g.linkProgram(pr);if(!g.getProgramParameter(pr,g.LINK_STATUS))console.log('link',g.getProgramInfoLog(pr));g.useProgram(pr);
 g.bindBuffer(g.ARRAY_BUFFER,g.createBuffer());g.bufferData(g.ARRAY_BUFFER,new Float32Array([-1,-1,3,-1,-1,3]),g.STATIC_DRAW);g.enableVertexAttribArray(0);g.bindAttribLocation(pr,0,'a');g.vertexAttribPointer(g.getAttribLocation(pr,'a'),2,g.FLOAT,false,0,0);
 const u=n=>g.getUniformLocation(pr,n);const hex=h=>[1,3,5].map(i=>parseInt(h.slice(i,i+2),16)/255);
 window.draw=async(j)=>{const W=j.w,H=j.h;const c=document.createElement('canvas');c.width=W;c.height=H;const x=c.getContext('2d');
  g.uniform2f(u('R'),T,T);g.uniform2f(u('full'),W,H);g.uniform1f(u('seed'),j.seed??1);g.uniform1i(u('scene'),j.scene);g.uniform1i(u('look'),j.look??0);
  ['cTop','cMid','cLow','cSun','cInk'].forEach((k,i)=>g.uniform3f(u(k),...hex(j.pal[i])));g.uniform2f(u('sun'),...(j.sun??[0,.15]));g.uniform1f(u('sunR'),j.r??.1);g.uniform1f(u('zoom'),j.zoom??1);g.uniform2f(u('pan'),...(j.pan??[0,0]));
  for(let y=0;y<H;y+=T)for(let xx=0;xx<W;xx+=T){g.uniform2f(u('O'),xx,H-y-T);g.viewport(0,0,T,T);g.drawArrays(g.TRIANGLES,0,3);x.drawImage(g.canvas,xx,y);}
  if(j.svg){const im=new Image();im.src='data:image/svg+xml;utf8,'+encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">${j.svg}</svg>`);await im.decode();x.drawImage(im,0,0);}
  return c.toDataURL(j.png?'image/png':'image/webp',j.q??.82).split(',')[1];};
},readFileSync(new URL('./scenes.glsl',import.meta.url),'utf8'));
for(const j of JOBS){if(only&&!new RegExp(only).test(j.name))continue;const t=Date.now();const d=await p.evaluate(x=>window.draw(x),j);const buf=Buffer.from(d,'base64');writeFileSync(`${out}/${j.name}.${j.png?'png':'webp'}`,buf);console.log(j.name,Math.round(buf.length/1024)+'KB',Date.now()-t+'ms');}
await b.close();
