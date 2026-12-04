// Export one self-contained HTML with the original UI modules and locally generated metadata.
import fs from 'node:fs/promises';
import path from 'node:path';
import {createRequire} from 'node:module';
import {WEB,DIR,ROOT,styles,html} from './layout.mjs';
import {adaptWorks} from './adapter.mjs';
const req=createRequire(path.join(ROOT,'package.json'));
const viteReq=createRequire(createRequire(req.resolve('vitest/package.json')).resolve('vite/package.json'));
const esbuild=viteReq('esbuild');
const index=await styles(), rig=await fs.readFile(path.join(ROOT,'tools/ui-qa/rig.mjs'),'utf8');
const source=(await fs.readFile(path.join(DIR,'browser.js'),'utf8')).replace("import('/v35/shell.js')","import('./v35/shell.js')");
const assetMime={'.png':'image/png','.jpg':'image/jpeg','.jpeg':'image/jpeg','.webp':'image/webp','.svg':'image/svg+xml','.gif':'image/gif','.ico':'image/x-icon','.woff2':'font/woff2','.woff':'font/woff'};
const assets={}, json={};
async function scan(dir){
 for(const e of await fs.readdir(dir,{withFileTypes:true})){
  if(e.name.startsWith('.')||e.name==='server-bundle'||e.name==='node_modules'||e.name==='test-support')continue;
  const f=path.join(dir,e.name);
  if(e.isDirectory()){await scan(f);continue;}
  const ext=path.extname(f),key='/'+path.relative(WEB,f).split(path.sep).join('/');
  if(!assetMime[ext]&&ext!=='.json')continue;
  const stat=await fs.stat(f);
  if(stat.size>2*1024*1024)continue;
  const b=await fs.readFile(f);
  if(ext==='.json')json[key]=b.toString('utf8');
  else assets[key]='data:'+assetMime[ext]+';base64,'+b.toString('base64');
 }
}
await scan(WEB);
function cssInline(css,base){
 return css.replace(/url\(\s*(['"]?)([^'")]+)\1\s*\)/g,(all,q,url)=>{
  if(url.startsWith('data:'))return all;
  const key=new URL(url,'https://design-lab.invalid'+base).pathname;
  return assets[key]?'url("'+assets[key]+'")':'url("data:,")';
 });
}
let css=cssInline(index.fontCss,'/');
for(const link of index.links)css+='\n'+cssInline(await fs.readFile(path.join(WEB,link.slice(1)),'utf8'),link);
const metadata=JSON.parse(await fs.readFile(path.join(DIR,'metadata.generated.json'),'utf8'));
const setup='globalThis.__LAB_META='+JSON.stringify(metadata)+';globalThis.__LAB_PORTABLE=true;globalThis.__LAB_JSON='+JSON.stringify(json)+';globalThis.__LAB_ASSETS='+JSON.stringify(Object.fromEntries(Object.entries(assets).filter(([k])=>!/\.(woff2?|ttf)$/.test(k))))+';\n'+
  'const labAsset=(v)=>{try{return globalThis.__LAB_ASSETS[new URL(v,"https://design-lab.invalid").pathname]||v}catch{return v}};'+
  'const patch=el=>{if(!(el instanceof Element))return;for(const a of ["src","poster","href"]){const v=el.getAttribute(a);if(v&&v.startsWith("/")){const n=labAsset(v);if(n!==v)el.setAttribute(a,n)}}for(const child of el.querySelectorAll("[src],[poster],[href]"))for(const a of ["src","poster","href"]){const v=child.getAttribute(a);if(v&&v.startsWith("/")){const n=labAsset(v);if(n!==v)child.setAttribute(a,n)}}};'+
  'new MutationObserver(rs=>{for(const r of rs){if(r.type==="attributes")patch(r.target);else for(const n of r.addedNodes)patch(n)}}).observe(document.documentElement,{subtree:true,childList:true,attributes:true,attributeFilter:["src","poster","href"]});';
const result=await esbuild.build({
 stdin:{contents:setup+'\n'+source,resolveDir:WEB,sourcefile:'design-lab-entry.js',loader:'js'},
 bundle:true,write:false,format:'esm',platform:'browser',target:'es2022',logLevel:'warning',
 plugins:[{name:'lab-fixtures',setup(build){
  build.onResolve({filter:/^\/(v35|lib|pwa|addons|screens|desktop)\//},args=>({path:path.join(WEB,args.path.slice(1))}));
  build.onLoad({filter:/[\\/]v35[\\/]works\.js$/},async args=>({contents:adaptWorks(await fs.readFile(args.path,'utf8'),rig),loader:'js'}));
 }}]
});
const code=result.outputFiles[0].text.replace(/<\/script/gi,'<\\/script');
const output=path.join(ROOT,'design-lab-out');
await fs.mkdir(output,{recursive:true});
await fs.writeFile(path.join(output,'VANTARA-Design-Lab.html'),html({portable:true,css:'<style>'+css.replace(/<\/style/gi,'<\\/style')+'</style>',script:'<script type="module">'+code+'</script>'}));
console.log('Created',path.join(output,'VANTARA-Design-Lab.html'));
