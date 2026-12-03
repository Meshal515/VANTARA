import { endpoints } from '../lib/config.js';
import { SERVERS_KEY } from '../lib/residency.js';

const PRODUCTION='https://vantara-sync.ngm-309.workers.dev';
const originOf=value=>{try{return new URL(value).origin;}catch{return null;}};
/**
 * طلبات خادم المزامنة عبر العملية الرئيسية (بلا CORS). الخادم هو ما في «عناوين الخادم» إن غيّره المستخدم، لا عنوان
 * مكتوب في الكود (خطة «Cloudflare طبقة اختيارية» العمود 4): يُعلن للعملية الرئيسية مرة عند الإقلاع.
 */
export function installFirstPartyTransport(g=globalThis, { server=()=>endpoints().sync }={}) {
  if(!g.VantaraDesktop?.requestFirstParty||!g.fetch||g.VantaraFirstPartyTransport)return false;
  const original=g.fetch.bind(g);
  const declaredOrigins=new Map([[PRODUCTION,Promise.resolve(true)]]);
  const ensureOrigin=(origin)=>{
    if(!origin)return Promise.resolve(false);
    if(declaredOrigins.has(origin))return declaredOrigins.get(origin);
    const p=typeof g.VantaraDesktop.setFirstPartyOrigin==='function'
      ?Promise.resolve(g.VantaraDesktop.setFirstPartyOrigin({origin})).catch(()=>false):Promise.resolve(true);
    declaredOrigins.set(origin,p);
    return p;
  };
  let initialTarget=PRODUCTION;
  try{initialTarget=originOf(server())??PRODUCTION;}catch{/* إعداد غير مقروء: الأصلي */}
  void ensureOrigin(initialTarget);
  const ONBOARDING_PATHS = new Set([
    '/v1/server/bootstrap',
    '/v1/server/prejoin',
    '/v1/membership/request',
    '/v1/membership/cancel',
    '/v1/membership/status',
    '/v1/trust/recover',
  ]);
  const isVantaraServerUrl=(url)=>{
    const isApi = url.pathname.startsWith('/v1/');
    const isHealth = url.pathname === '/health';
    if(!isApi && !isHealth)return false;
    if(ONBOARDING_PATHS.has(url.pathname) && (url.protocol==='https:' || (url.protocol==='http:' && ['127.0.0.1','localhost'].includes(url.hostname))))return true;
    let active=PRODUCTION;
    try{active=originOf(server())??PRODUCTION;}catch{}
    if(url.origin===active)return true;
    try{
      const saved=JSON.parse(g.localStorage?.getItem(SERVERS_KEY)||'[]');
      if(Array.isArray(saved)&&saved.some(s=>originOf(s?.url)===url.origin))return true;
    }catch{}
    return false;
  };
  g.fetch=async(input,options={})=>{
    const url=new URL(typeof input==='string'?input:input instanceof URL?input.href:input.url,g.location?.href??'vantara://app/');
    if(!isVantaraServerUrl(url))return original(input,options);
    await ensureOrigin(url.origin);
    const request=new Request(input instanceof Request?input:url.href,options);
    if(request.signal.aborted)throw new DOMException('ألغي الطلب','AbortError');
    const headers=Object.fromEntries(request.headers);
    const payload={url:request.url,method:request.method,headers};
    if(!['GET','HEAD'].includes(request.method)){
      if(/^(application\/json|text\/)/i.test(request.headers.get('content-type')??''))payload.body=await request.text();
      else{const bytes=new Uint8Array(await request.arrayBuffer());if(bytes.length>4*1024*1024)throw new Error('الملف أكبر من الحد');let raw='';for(let i=0;i<bytes.length;i+=8192)raw+=String.fromCharCode(...bytes.subarray(i,i+8192));payload.bodyBase64=btoa(raw);}
    }
    const out=await g.VantaraDesktop.requestFirstParty(payload);
    if(request.signal.aborted)throw new DOMException('ألغي الطلب','AbortError');
    return new Response(out.status===204?null:out.text,{status:out.status,headers:out.headers});
  };
  g.VantaraFirstPartyTransport=true;
  return true;
}
