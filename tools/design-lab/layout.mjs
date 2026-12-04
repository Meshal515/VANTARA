import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
export const ROOT=fileURLToPath(new URL('../../',import.meta.url));
export const WEB=path.join(ROOT,'apps/web');
export const DIR=fileURLToPath(new URL('./',import.meta.url));
export async function styles(){
  const index=await fs.readFile(path.join(WEB,'index.html'),'utf8');
  return {links:[...index.matchAll(/href="(\/[^"]*\.css)"/g)].map(m=>m[1]),fontCss:/<style>([\s\S]*?)<\/style>/.exec(index)?.[1]??''};
}
const panelCss='#lab-toggle{position:fixed;z-index:9000;left:6px;top:6px;border:1px solid #555;background:#161616;color:#ccc;border-radius:7px;padding:5px 8px;font:11px system-ui}#lab-panel{position:fixed;z-index:9001;left:6px;top:42px;width:min(300px,88vw);max-height:80vh;overflow:auto;background:#151515;border:1px solid #444;border-radius:14px;padding:12px;color:#eee;font:14px system-ui}#lab-panel[hidden]{display:none}#lab-panel button{display:inline-block;background:#282828;border:0;border-radius:6px;color:#eee;padding:8px;margin:3px;cursor:pointer}#lab-status{font-size:12px;color:#aaa}';
export function html({css='',script='',portable=false}){
 const csp=portable?"default-src 'none'; script-src 'unsafe-inline' blob:; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; connect-src 'none'; worker-src 'none'; frame-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'":"default-src 'none'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self'; worker-src 'none'; frame-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'";
 return '<!doctype html><html dir="rtl" lang="ar"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><meta http-equiv="Content-Security-Policy" content="'+csp+'"><meta name="color-scheme" content="dark"><title>VANTARA Design Lab</title>'+css+'<style>'+panelCss+'</style></head><body style="margin:0;background:#000;color:#fff"><div id="root"></div><button id="lab-toggle" type="button">LAB</button><aside id="lab-panel" hidden><div id="lab-status">جارٍ تشغيل المعاينة...</div><h3>الأقسام</h3><button data-section="manga">مانجا</button><button data-section="anime">أنمي</button><button data-section="cinema">سينما</button><h3>الشاشات</h3>'+[['home','الرئيسية'],['library','المكتبة'],['discover','اكتشف'],['search','بحث'],['settings','الإعدادات'],['downloads','التحميلات'],['insights','الإحصائيات'],['majlis','الاجتماع'],['profile','حسابي'],['categories','التصنيفات']].map(([id,label])=>'<button data-page="'+id+'">'+label+'</button>').join('')+'<h3>تفاصيل الأعمال</h3><button data-work="manga">مانجا</button><button data-work="anime">أنمي</button><button data-work="series">مسلسل</button><button data-work="movie">فيلم</button><p>بيانات وهمية. لا تشغيل أو مزامنة أو حسابات حقيقية.</p></aside>'+script+'</body></html>';
}
