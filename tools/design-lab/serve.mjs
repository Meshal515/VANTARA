// Static local HTTP transport, not a VANTARA backend.
import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import {WEB,DIR,ROOT,styles,html} from './layout.mjs';
import {adaptWorks} from './adapter.mjs';
const index=await styles(), rig=await fs.readFile(path.join(ROOT,'tools/ui-qa/rig.mjs'),'utf8');
const entry=await fs.readFile(path.join(DIR,'browser.js'),'utf8');
const mime={'.js':'text/javascript','.mjs':'text/javascript','.css':'text/css','.json':'application/json','.svg':'image/svg+xml','.png':'image/png','.webp':'image/webp','.jpg':'image/jpeg','.jpeg':'image/jpeg','.woff2':'font/woff2','.woff':'font/woff','.ico':'image/x-icon'};
const page=html({css:index.links.map(x=>'<link rel="stylesheet" href="'+x+'">').join('')+'<style>'+index.fontCss+'</style>',script:'<script type="module" src="/__lab.js"></script>'});
const server=http.createServer(async(req,res)=>{
 try{
  res.setHeader('X-Content-Type-Options','nosniff');
  res.setHeader('Cache-Control','no-store');
  if(!['GET','HEAD'].includes(req.method)){res.writeHead(405).end();return;}
  const p=decodeURIComponent(new URL(req.url,'http://localhost').pathname);
  if(p==='/'||p==='/index.html'){res.setHeader('Content-Type','text/html; charset=utf-8');return res.end(page);}
  if(p==='/__lab.js'){res.setHeader('Content-Type','text/javascript; charset=utf-8');return res.end(entry);}
  if(p.startsWith('/v1/')||p==='/app.js'||p==='/sw.js'||p.startsWith('/server-bundle/')||p.includes('/.')||p.includes('\\')){res.writeHead(404).end();return;}
  const target=path.resolve(WEB,'.'+p);
  if(!target.startsWith(WEB+path.sep)||!mime[path.extname(target)]){res.writeHead(404).end();return;}
  let body=await fs.readFile(target);
  if(p==='/v35/works.js')body=adaptWorks(body.toString('utf8'),rig);
  res.setHeader('Content-Type',mime[path.extname(target)]);res.end(req.method==='HEAD'?undefined:body);
 }catch{res.writeHead(404).end();}
});
const port=Number(process.env.VANTARA_LAB_PORT||4173);
server.listen(port,'127.0.0.1',()=>console.log('VANTARA Design Lab: http://127.0.0.1:'+port));
