import http from 'node:http';
import { engineArgs, libtorrentArgs, engineOrder, selectTorrentFile } from './torrent-policy.mjs';
import { autoSubtitles, chooseAudio, speaks } from './track-choice.mjs';
import { mpvLanguages, readTune, subtitleStyle } from './player-tune.mjs';
export { engineArgs, libtorrentArgs, engineOrder, selectTorrentFile } from './torrent-policy.mjs';
import { createPlaybackBudget } from './playback-budget.mjs';
import { createStartupTrace } from './startup-trace.mjs';
import { createTorrentReplayCache } from './torrent-replay-cache.mjs';
import { createReplayRecorder, sendReplayPrefix } from './torrent-replay-http.mjs';
import { inspectMp4Index } from './mp4-bootstrap.mjs';
import https from 'node:https';
import net from 'node:net';
import dgram from 'node:dgram';
import dns from 'node:dns/promises';
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import fs, { mkdir, rm } from 'node:fs/promises';
import { join, basename, resolve, sep } from 'node:path';
import { tmpdir, freemem } from 'node:os';
import { selectTorrentCacheRoot, windowsFixedRoots, prepareTorrentCache, cacheFreeBytes, validateStreamingHeadroom } from './torrent-cache.mjs';
import { createResumePoints, prewarmRanges, resumePoint } from './resume-points.mjs';
import { createPreviewProcess } from './preview-process.mjs';
import { planWindow, readNeedsRebuild, rangeStart, createHolePuncher, safeEvictionEnd } from './torrent-window.mjs';
import { createUnblockingLookup, FragmentingAgent, looksLikeSniReset, describeNetError } from './net-unblock.mjs';

// DoH أولًا ثم DNS النظام، مثل الـAPK (AnimeDns): حجب DNS عند المزوّد لا يُسقط المصادر ولا الإضافات.
const unblockingLookup = createUnblockingLookup();
const systemLookup = host => dns.lookup(host, { all: true, verbatim: true });
/** مضيفات نجحت بتقسيم ClientHello: طلباتها التالية تذهب بالتقسيم مباشرة (AnimeHostRouter.fragmentHosts). */
const fragmentHosts = new Set();

const secret = () => randomBytes(24).toString('hex');
export function validateResourceRequest({url,method='GET',body=null,headers={},binary=false,follow=true}={}) {
  const checked=publicURL(url);
  if(!['GET','POST'].includes(method)||body!=null&&(typeof body!=='string'||Buffer.byteLength(body)>65536)||method==='GET'&&body!=null)throw new Error('طلب المصدر غير صالح');
  const out=checkedHeaders(headers);
  const allowed=new Set(['accept','accept-language','content-type','referer','user-agent','x-requested-with','x-csrf-token']);
  for(const key of Object.keys(out))if(!allowed.has(key.toLowerCase()))throw new Error('ترويسة المصدر غير مسموحة');
  return {url:checked.href,method,body,headers:out,binary:binary===true,follow:follow!==false};
}
const cancelled = () => new Error('ألغيت جلسة التشغيل');
const plain = v => v && typeof v === 'object' && !Array.isArray(v);
const sleep = (ms, signal) => new Promise((resolve, reject) => {
  if (signal?.aborted) return reject(cancelled());
  const timer = setTimeout(done, ms);
  function done() { signal?.removeEventListener('abort', abort); resolve(); }
  function abort() { clearTimeout(timer); reject(cancelled()); }
  signal?.addEventListener('abort', abort, { once: true });
});
function publicAddress(address) {
  const family = net.isIP(address);
  if (family === 4) {
    const [a,b] = address.split('.').map(Number);
    return !(a === 0 || a === 10 || a === 127 || a >= 224 || a === 169 && b === 254 ||
      a === 172 && b >= 16 && b <= 31 || a === 192 && (b === 168 || b === 0) ||
      a === 100 && b >= 64 && b <= 127 || a === 198 && (b === 18 || b === 19));
  }
  // IPv6 global unicast only. This excludes mapped IPv4, ULA, link-local,
  // multicast, unspecified, loopback and transition prefixes.
  if (family === 6) {
    const s = address.toLowerCase();
    return /^[23][a-f0-9]{3}:/.test(s) && !/^2001:(?:0:|db8:|10:|20:)/.test(s) && !/^2002:/.test(s);
  }
  return false;
}
function publicURL(input) {
  let url;
  try { if (typeof input !== 'string' || input.length > 16000 || /[\x00-\x20\x7f]/.test(input)) throw 0; url = new URL(input); } catch { throw new Error('رابط HTTPS غير صالح'); }
  const host = url.hostname.replace(/^\[|\]$/g, '').toLowerCase();
  if (url.protocol !== 'https:' || url.username || url.password || url.port && url.port !== '443' ||
    host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local') || !host.includes('.') && !net.isIP(host) ||
    net.isIP(host) && !publicAddress(host)) throw new Error('رابط غير مسموح أو هدف داخلي');
  return url;
}
export async function resolvePublicURL(input, lookup = unblockingLookup) {
  const url = publicURL(input), host = url.hostname.replace(/^\[|\]$/g, '');
  const addresses = net.isIP(host) ? [{address:host,family:net.isIP(host)}] : await lookup(host);
  if (!addresses.length || addresses.some(x => !publicAddress(x.address))) throw new Error('رابط يشير إلى هدف داخلي');
  return { url, ...(addresses.find(address=>address.family===4)??addresses[0]) };
}
function checkedHeaders(value = {}) {
  if (!plain(value) || Object.keys(value).length > 32) throw new Error('رؤوس الفيديو غير صالحة');
  const result = {};
  for (const [key,val] of Object.entries(value)) {
    if (!/^[!#$%&'*+.^_`|~0-9a-z-]{1,80}$/i.test(key) || typeof val !== 'string' || val.length > 8192 ||
      /[\x00-\x1f\x7f]/.test(val) || /^(host|connection|content-length|transfer-encoding|proxy-authorization|proxy-connection|accept-encoding|range)$/i.test(key)) throw new Error('رؤوس الفيديو غير صالحة');
    result[key] = val;
  }
  return result;
}
export function validateCandidate(candidate) {
  if (!plain(candidate)) throw new Error('بيانات التشغيل غير صالحة');
  const headers = checkedHeaders(candidate.headers ?? {});
  if (candidate.infoHash != null || candidate.magnet != null) {
    const hash = String(candidate.infoHash ?? '').toLowerCase();
    if (!/^[a-f0-9]{40}$/.test(hash) || candidate.fileIdx != null && (!Number.isSafeInteger(candidate.fileIdx) || candidate.fileIdx < 0)) throw new Error('hash أو fileIdx غير صالح');
    let magnet = candidate.magnet;
    if (magnet != null) {
      let parsed;
      try { parsed = new URL(magnet); } catch { throw new Error('magnet غير صالح'); }
      if (typeof magnet !== 'string' || magnet.length > 16000 || /[\x00-\x1f\x7f]/.test(magnet) || parsed.protocol !== 'magnet:' ||
        parsed.searchParams.getAll('xt').some(x => x.toLowerCase() !== `urn:btih:${hash}`) || !parsed.searchParams.has('xt') ||
        [...parsed.searchParams.keys()].some(x => !['xt','tr','dn'].includes(x))) throw new Error('magnet غير صالح أو يخالف hash');
      // Preserve trackers and display name, never permit xs/as URLs that could
      // make the engine fetch unsolicited resources.
      for (const tracker of parsed.searchParams.getAll('tr')) validateTracker(tracker);
    } else magnet = `magnet:?xt=urn:btih:${hash}`;
    const uri = new URL(magnet);
    for (const source of candidate.sources ?? []) {
      if (typeof source !== 'string' || source.length > 2000) throw new Error('مصدر تورنت غير صالح');
      if (source.startsWith('tracker:')) { const tr = source.slice(8); validateTracker(tr); if (!uri.searchParams.getAll('tr').includes(tr)) uri.searchParams.append('tr',tr); }
      else if (!/^dht:[a-f0-9]{40}$/i.test(source)) throw new Error('مصدر تورنت غير صالح');
    }
    // متتبّعات الإضافة أولًا ثم القائمة العامة (نفس أندرويد): إضافة بلا متتبّعات لا تُترك لـDHT وحده
    const present = uri.searchParams.getAll('tr');
    for (const tr of mergeTrackers(present).slice(present.length)) uri.searchParams.append('tr',tr);
    return {...candidate,infoHash:hash,magnet:uri.href,headers};
  }
  const url = publicURL(candidate.url).href;
  if (candidate.type === 'dash' || /\.mpd(?:\?|$)/i.test(url)) throw new Error('DASH غير مدعوم في النسخة التجريبية؛ اختر رابط فيديو أو HLS');
  return {...candidate,url,headers};
}
function validateTracker(input) {
  let u; try { u = new URL(input); } catch { throw new Error('tracker غير صالح'); }
  const host=u.hostname.replace(/^\[|\]$/g,'');
  if (!['https:','http:','udp:'].includes(u.protocol) || u.username || u.password || input.length > 2000 || /[\x00-\x20\x7f]/.test(input) ||
    !host.includes('.') && !net.isIP(host) || host.endsWith('.local') || host.endsWith('.localhost') || net.isIP(host) && !publicAddress(host)) throw new Error('tracker غير صالح');
}
/**
 * متتبّعات عامة معروفة وثابتة (نفس TorrentPolicy.PUBLIC_TRACKERS في أندرويد): مجالات عامة لا عناوين
 * رقمية، وتمرّ بـvalidateTracker نفسه مثل أي متتبّع من الإضافة. rqbit يعلن لها كلها بالتوازي.
 */
export const PUBLIC_TRACKERS = Object.freeze([
  'udp://tracker.opentrackr.org:1337/announce',
  'udp://open.demonii.com:1337/announce',
  'udp://open.stealth.si:80/announce',
  'udp://tracker.torrent.eu.org:451/announce',
  'udp://exodus.desync.com:6969/announce',
  'udp://explodie.org:6969/announce',
  'udp://tracker.theoks.net:6969/announce',
  'udp://opentracker.io:6969/announce',
  'udp://tracker.dler.org:6969/announce',
  'udp://tracker-udp.gbitt.info:80/announce',
  // شبكات تحجب UDP: نسخة HTTP/HTTPS
  'http://tracker.opentrackr.org:1337/announce',
  'https://tracker.gbitt.info:443/announce',
]);
export const MAX_ANNOUNCE = 48;
/** متتبّعات الإضافة كما هي وبترتيبها، ثم العامة غير المكررة حتى MAX_ANNOUNCE. */
export function mergeTrackers(addon, defaults = PUBLIC_TRACKERS) {
  const key = value => String(value).trim().replace(/\/+$/,'').toLowerCase();
  const seen = new Set(addon.map(key)), out = [...addon];
  for (const tracker of defaults) {
    if (out.length >= MAX_ANNOUNCE) break;
    if (seen.has(key(tracker))) continue;
    validateTracker(tracker);seen.add(key(tracker));out.push(tracker);
  }
  return out;
}
/**
 * المشاركون الذين رآهم rqbit أثناء جلب بيانات المغناطيس (list_only) يُمرَّرون كـinitial_peers
 * لإضافة التنزيل الفعلية، فلا يعيد rqbit البحث في DHT والمتتبّعات من الصفر قبل أول قطعة.
 * عناوين عامة فقط، وبصيغة SocketAddr التي يقبلها rqbit حرفيًا (عنوان واحد خاطئ = رفض الطلب كله).
 */
export const MAX_INITIAL_PEERS = 50;
export function initialPeers(seen) {
  if (!Array.isArray(seen)) return [];
  const out = new Set();
  for (const value of seen) {
    if (out.size >= MAX_INITIAL_PEERS) break;
    if (typeof value !== 'string' || value.length > 64) continue;
    const m = /^(?:(\d{1,3}(?:\.\d{1,3}){3})|\[([0-9a-fA-F:]{2,39})\]):(\d{1,5})$/.exec(value);
    if (!m) continue;
    const port = Number(m[3]);
    if (!(port >= 1 && port <= 65535)) continue;
    if (m[1]) {
      const octets = m[1].split('.').map(Number);
      if (octets.some(x => x > 255)) continue;
      const ip = octets.join('.');
      if (publicAddress(ip)) out.add(`${ip}:${port}`);
    } else if (net.isIPv6(m[2]) && publicAddress(m[2])) out.add(`[${m[2].toLowerCase()}]:${port}`);
  }
  return [...out];
}
function bounded(value, fallback, low, high) {
  if (value == null) return fallback;
  if (!Number.isSafeInteger(value) || value < low || value > high) throw new Error('حد الطلب غير صالح');
  return value;
}
/**
 * صفحة تحقق بدل المحتوى: Cloudflare («Just a moment»، cf-mitigated، challenge-platform) وحمايات الاستضافة
 * («One moment, please» من SiteGround/Imunify، sgcaptcha). «One moment» كانت تمر كصفحة عادية فيرى القارئ قائمة فارغة
 * بلا سبب. متصفح المصادر المخفي (source-browser.cjs) يحلّها كما يحلها WebView الـAPK.
 */
export function challengePage({status,headers={},text=''}={}) {
  const mitigated=String(headers['cf-mitigated']??headers['Cf-Mitigated']??'').toLowerCase()==='challenge';
  if(mitigated)return true;
  const head=String(text).slice(0,16*1024);
  if(/<title>\s*(?:just a moment|one moment,? please|attention required|checking your browser|please wait|ddos-guard)/i.test(head))return true;
  if(/cf-chl-|\/cdn-cgi\/challenge-platform\/|sgcaptcha|__cf_chl_|_imunify/i.test(head)&&(status===403||status===503||status===429||/<title>/i.test(head)&&head.length<16000))return true;
  return false;
}
/** هوية متصفح حقيقي لطلبات المصادر (كالـAPK والويب): «Mozilla/5.0 VANTARA/Windows» تُقرأ هوية آلي فتزيد صفحات التحقق. */
const BROWSER_HOST_MS=30*60*1000;
export const SOURCE_USER_AGENT='Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

function readResponse(response, limit, decode=data=>data.toString('utf8')) {
  return new Promise((resolve,reject) => {
    const chunks=[];let size=0;
    response.on('data', chunk => { size+=chunk.length; if (size > limit) { reject(new Error('حجم الاستجابة أكبر من الحد')); response.destroy(); } else chunks.push(chunk); });
    response.on('end', () => {try{resolve(decode(Buffer.concat(chunks)));}catch(error){reject(error);}});
    response.on('error',reject);
    response.on('aborted',()=>reject(new Error('انقطع نقل الاستجابة')));
  });
}
async function secureResponse(url, {headers={},signal,timeout=15000,method='GET',body=null,lookup=unblockingLookup}={}) {
  if (signal?.aborted) throw cancelled();
  const pinned = await new Promise((resolve,reject) => {
    const abort = () => reject(cancelled());
    signal?.addEventListener('abort',abort,{once:true});
    resolvePublicURL(url,lookup).then(resolve,reject).finally(() => signal?.removeEventListener('abort',abort));
  });
  if (signal?.aborted) throw cancelled();
  const host=pinned.url.hostname;
  // Pin the validated DNS answer for this connection to prevent rebinding.
  const attempt=fragment=>new Promise((resolve,reject) => {
    const agent=fragment?new FragmentingAgent({address:pinned.address}):false;
    const request=https.request(pinned.url,{method,headers,signal,agent,servername:host,
      lookup:(_host, options, cb) => options?.all ? cb(null,[{address:pinned.address,family:pinned.family}]) : cb(null,pinned.address,pinned.family)},resolve);
    request.setTimeout(timeout,()=>request.destroy(Object.assign(new Error('انتهت مهلة HTTPS'),{code:'ETIMEDOUT'})));
    request.on('error',reject); request.end(body);
  });
  if(pinned.url.protocol!=='https:')return attempt(false);
  if(fragmentHosts.has(host))return attempt(true);
  try { return await attempt(false); }
  catch(error) {
    // نمط حجب SNI: أعد مرة واحدة بتقسيم ClientHello (نفس الـAPK)، وتذكّر المضيف إن نجحت.
    if(signal?.aborted||!looksLikeSniReset(error))throw error;
    const response=await attempt(true).catch(again=>{throw Object.assign(again,{first:error});});
    fragmentHosts.add(host);
    return response;
  }
}
async function localJSON(base,path,{body,signal,timeout=15000,auth}={}) {
  return new Promise((resolve,reject) => {
    const req=http.request(new URL(path,base),{method:body==null?'GET':'POST',signal,headers:{Authorization:`Basic ${Buffer.from(auth).toString('base64')}`,'content-type':'text/plain','x-req-timeout-ms':String(timeout)}}, async res => {
      try { const text=await readResponse(res,4*1024*1024); if (res.statusCode>=400) {const error=new Error('رفض محرك التورنت الطلب');error.status=res.statusCode;throw error;}resolve(JSON.parse(text)); } catch(e) {reject(e);} });
    req.setTimeout(timeout,()=>req.destroy(new Error('انتهت مهلة بيانات التورنت')));req.on('error',reject);req.end(body);
  });
}
/** حقل القطع المنزّلة من rqbit (Msb0). */
async function localBitfield(base,path,{signal,timeout=5000,auth}={}) {
  return new Promise((resolve,reject) => {
    const req=http.request(new URL(path,base),{method:'GET',signal,headers:{Authorization:`Basic ${Buffer.from(auth).toString('base64')}`,Accept:'application/octet-stream'}},res=>{
      const chunks=[];let size=0;
      res.on('data',c=>{size+=c.length;if(size>8*1024*1024){res.destroy();reject(new Error('حقل القطع كبير'));}else chunks.push(c);});
      res.on('end',()=>res.statusCode>=400?reject(new Error('رفض محرك التورنت الطلب')):resolve({bits:Buffer.concat(chunks),length:Number(res.headers['x-bitfield-len'])}));
      res.on('error',reject);
    });
    req.setTimeout(timeout,()=>req.destroy(new Error('انتهت مهلة حقل القطع')));req.on('error',reject);req.end();
  });
}
/** هل المسار داخل المجلد فعلًا (بعد التطبيع)؟ */
export function insideDir(file,dir,platform=process.platform) {
  const norm=v=>{const r=resolve(String(v));return platform==='win32'?r.toLowerCase():r;};
  const f=norm(file),d=norm(dir);
  return f.startsWith(d.endsWith(sep)?d:d+sep);
}
const hasPiece=(bits,i)=>i>=0&&(i>>3)<bits.length&&((bits[i>>3]>>(7-(i&7)))&1)===1;
/** نهاية المنزّل المتصل من موضع المشاهدة (بايت داخل الملف)، أو null. */
export function contiguousEndFrom(bits,{fileOffset,fileLength,pieceLength,totalPieces},fromByte) {
  if(!(pieceLength>0)||!Number.isFinite(fromByte))return null;
  let piece=Math.floor((fileOffset+fromByte)/pieceLength);
  const last=Math.min(totalPieces-1,Math.floor((fileOffset+fileLength-1)/pieceLength));
  while(piece<=last&&hasPiece(bits,piece))piece++;
  return Math.min(fileLength,Math.max(0,piece*pieceLength-fileOffset));
}
/** طول القطعة من عددها وحجم التورنت: قوة اثنين (المعيار)؛ وإلا القسمة المقرّبة لأعلى. */
export function pieceLengthOf(totalBytes,totalPieces) {
  if(!(totalPieces>0)||!(totalBytes>0))return 0;
  const raw=Math.ceil(totalBytes/totalPieces);
  const power=2**Math.ceil(Math.log2(raw));
  return Math.ceil(totalBytes/power)===totalPieces?power:raw;
}

// list_only لا يبدأ تنزيل الفيلم: إعادة محاولة قصيرة ومحدودة تمنع
// سقوط الجلسة بسبب 502/503 أو reset مؤقت أثناء جلب بيانات المغناطيس.
export function retryableMetadataFailure(error) {
  const code=String(error?.code ?? '');
  const status=Number(error?.status);
  // 400/401/403/404 are deterministic failures: never repeat bad requests.
  if (Number.isFinite(status) && status >= 400) return status === 408 || status === 429 || status >= 500;
  return ['ECONNRESET','ECONNREFUSED','EPIPE','ETIMEDOUT','EAI_AGAIN'].includes(code) ||
    /انقطع نقل|مهلة بيانات التورنت/.test(String(error?.message ?? ''));
}
async function getTorrentMetadata(request, sleepFor, isCurrent) {
  let last;
  for(let attempt=0;attempt<3;attempt++) {
    isCurrent();
    try {return await request();} catch(error) {
      last=error;
      if(attempt===2 || !retryableMetadataFailure(error)) throw error;
      await sleepFor((attempt+1)*600);
    }
  }
  throw last;
}

async function port() {
  const server=net.createServer();await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});
  const result=server.address().port;await new Promise(resolve=>server.close(resolve));return result;
}
/** هل المنفذ متاح لـUDP على كل الواجهات؟ (المحرك يستمع عليها لـuTP وDHT) */
function udpFree(p) {
  return new Promise(resolve=>{const s=dgram.createSocket('udp4');s.once('error',()=>{try{s.close();}catch{}resolve(false);});s.bind(p,'0.0.0.0',()=>s.close(()=>resolve(true)));});
}
/**
 * منفذ المشاركين: حر لـTCP **ولـUDP معًا**. ويندوز يحجز نطاقات منافذ (Hyper-V/WSL) قد تشمل UDP دون TCP، فيفشل ربط uTP
 * وDHT بصمت (WSAEACCES) والمحرك يعمل بنصف اتصالاته. (فشل Windows Debug 94: «sock_bind [uTP] forbidden by its access permissions».)
 */
export async function peerPort(pick=port,udp=udpFree,tries=20) {
  for(let i=0;i<tries;i++){const p=await pick();if(await udp(p))return p;}
  return pick();
}
function cleanEnv() {
  const env={...process.env};
  for (const key of Object.keys(env)) if (key.startsWith('RQBIT_') || ['RUST_LOG','LISTEN_FDS','LISTEN_PID','HTTP_PROXY','HTTPS_PROXY','ALL_PROXY','http_proxy','https_proxy','all_proxy'].includes(key)) delete env[key];
  return env;
}
function child(state, executable, args, env, fail) {
  const processChild=spawn(executable,args,{env,stdio:'ignore',windowsHide:true,shell:false});state.children.add(processChild);
  processChild.once('error',()=>fail('تعذر تشغيل البرنامج المرفق'));
  processChild.once('exit',(code,signal)=>{state.children.delete(processChild); if (!state.stopped) fail('أغلق البرنامج المرفق',code,signal);});
  return processChild;
}
async function kill(processChild) {
  if (processChild.exitCode != null || processChild.signalCode != null) return;
  await new Promise(resolve => {
    let done=false;
    const finish=()=>{if(done)return;done=true;clearTimeout(timer);clearTimeout(deadline);resolve();};
    processChild.once('exit',finish);processChild.once('error',finish);
    const timer=setTimeout(()=>processChild.kill('SIGKILL'),1500);
    const deadline=setTimeout(finish,3000);
    processChild.kill();
  });
}
/**
 * أول إجابة من خادم محلي يقوم الآن: محاولة كل 120ms فوق التي قبلها. ويندوز يبقى نحو ثانية على منفذ لم يُفتح بعد قبل أن يرفضه،
 * فسؤال واحد بعد الآخر يضيّعها بعد أن يكون المحرك قد جهز.
 */
async function firstAnswer(ask, gone, parent, every = 120) {
  const all=new AbortController(),stop=()=>all.abort();parent?.addEventListener('abort',stop,{once:true});
  try {
    const tries=[];
    while(!gone()&&!all.signal.aborted&&tries.length<8) {
      const one=ask(all.signal);one.catch(()=>{});tries.push(one);
      const answer=await Promise.race([Promise.any(tries).catch(()=>null),sleep(every).then(()=>null)]);
      if(answer)return answer;
    }
    return await Promise.any(tries);
  } catch(error) { throw error?.errors?.at(-1)??error; }
  finally { parent?.removeEventListener('abort',stop);all.abort(); }
}
async function connectIPC(state, path) {
  const deadline=Date.now()+15000;
  while (!state.stopped && Date.now()<deadline) {
    try {
      const socket=await new Promise((resolve,reject)=>{const socket=net.createConnection(path);socket.once('connect',()=>{socket.removeListener('error',reject);resolve(socket);});socket.once('error',reject);});
      if (state.stopped) { socket.destroy();throw cancelled(); } return socket;
    } catch { await sleep(40,state.controller.signal); }
  }
  throw new Error('لم يتصل المشغل بقناة التحكم');
}

/**
 * انتظار mpv قبل العرض: عند البدء ذاكرته فارغة فيدخل التخزين دائمًا (cache-pause-initial لم يكن يغيّر شيئًا)،
 * وcache-pause-wait هو ما يحدد البدء. قياس (mpv 0.37، HTTP محدود، 1080p 5Mbps، ثلاث جولات): 3 ث ← 2.04/3.85 ث حتى
 * الحركة عند 1.5/0.7MB/s؛ 0.5 ث ← 0.84/1.40 ث. نبدأ بنصف ثانية، وبعد أول توقف في المشاهدة نرفعها إلى 3 ث.
 */
export const START_CACHE_WAIT_SECONDS = 0.5;
/** ما تنتظره ترجمة إضافات بلغة ليست الأولى في قائمة الشخص. */
const SUBTITLE_GRACE_MS = 8_000;
export const REBUFFER_CACHE_WAIT_SECONDS = 3;
/**
 * أدوار التسخين على ويندوز. «المقترح» والمرور يجلبان أول 8MB (الرأس ومرفقات MKV المعتادة وأول مشهد) وآخر 2MB
 * (فهرس Cues، كـTAIL_INDEX_BYTES في الـAPK)؛ كانت 24MB+8MB: أبطأ اكتمالًا بثوانٍ وتنافس التشغيل إن ضُغط قبلها.
 * الخلفي أول 2MB فقط، واثنان كحد.
 */
export const PREWARM_ROLES=Object.freeze({
  top:Object.freeze({rank:3,limit:1,head:8*1024*1024,tail:2*1024*1024}),
  hover:Object.freeze({rank:2,limit:1,head:8*1024*1024,tail:2*1024*1024}),
  background:Object.freeze({rank:1,limit:2,head:2*1024*1024,tail:0}),
  // الحلقة التالية أثناء مشاهدة الحالية: وحده يعمل مع تشغيل قائم، وبعد أن يكتمل تنزيل الحالية حتى آخرها
  next:Object.freeze({rank:3,limit:1,head:8*1024*1024,tail:2*1024*1024}),
});
export function createDesktopServices({userData,binaries,onEvent=()=>{},platform=process.platform,videoHost=null,inputConf=null,subtitleFonts=null,firstFrameRecoveryMs=45000,firstFrameFailureMs=60000,windowTickMs=2000,windowLimits,holePuncher=null,dnsOverHttps=true,torrentMetadataStrategy='direct-index',torrentWarmup='container',replayCache=true,prewarmTtlMs=4*60*1000,torrentTestPeer=null,browserFetch=null,sourceUserAgent=SOURCE_USER_AGENT,warmTorrentMs=60000}) {
  if (typeof userData!=='string'||!(binaries?.rqbit||binaries?.libtorrent)||!binaries?.mpv) throw new Error('إعداد البرامج المرفقة غير صالح');
  let current=null,closed=false;
  /** مضيفات طلبت تحققًا: تُطلب من جلسة المتصفح المخفي حتى هذا الوقت. */
  const browserHosts=new Map();
  // انهيار libtorrent بعد جاهزيته يحجبه 10 دقائق؛ التشغيل التالي يبدأ بـrqbit مباشرة بدل تكرار الفشل.
  let libtorrentBlockedUntil=0;
  // DoH أولًا كالـAPK؛ الاختبارات التي تحاكي DNS النظام تطفئه صراحة.
  const lookup=dnsOverHttps?unblockingLookup:systemLookup;
  const puncher=holePuncher??createHolePuncher(platform);
  const states=new Set(), resourceControllers=new Set();
  const replayCaches=new Map();
  const replayFor=ownerId=>{
    if(!replayCache)return null;
    if(!replayCaches.has(ownerId)){
      const cache=createTorrentReplayCache({userData,ownerId});replayCaches.set(ownerId,cache);
      void cache.cleanup();
    }
    return replayCaches.get(ownerId);
  };
  // Electron owns the single-instance lock before constructing services.
  // This directory contains only disposable session downloads.
  // تعداد أقراص ويندوز عبر PowerShell يستغرق حتى 5 ث باردًا؛ يبدأ مع الخدمات لا عند الضغط على تشغيل،
  // ويُحدَّث في الخلفية بعد كل استعمال (قرص أُضيف أو أزيل). المساحة الحرة تُقرأ طازجة في كل تشغيل.
  let fixedRoots=platform==='win32'?windowsFixedRoots():null;
  // تسخين متعدد على المحرك الدائم: «المقترح» (top) ومرور الفأرة (hover) والصفوف الظاهرة (background).
  // المرور لا يرمي «المقترح»، والخلفي أصغر وأقل عددًا. المفتاح: infoHash|fileIdx
  const prewarms=new Map();
  const resumePoints=createResumePoints(join(userData,'engine-state','resume-points.json'));
  const isPrewarm=state=>{for(const p of prewarms.values())if(p.state===state)return true;return false;};
  /**
   * المحرك الدائم (مثل أندرويد وNuvio): عملية تورنت واحدة تعيش ما دام التطبيق مفتوحًا، لا عملية لكل تشغيل.
   * كان كل تشغيل يشغّل محركًا جديدًا وينتظر جاهزيته ويحمّل DHT ويكلم المتتبعات من الصفر. كل جلسة تضيف
   * تورنتها إليه (المحرك يعيد استعمال نفس البصمة)، وعدّاد مراجع لكل تورنت: حين لا يبقى له مستخدم يتوقف،
   * ويُحذف بملفه بعد [warmTorrentMs] إلا إن عاد إليه أحد قبلها. انهيار المحرك يُفشل جلساته كما كان، والتشغيل
   * التالي يبدأ محركًا جديدًا (rqbit احتياطًا كما هو).
   */
  let hub=null;
  const hubAlive=h=>[...h.children].some(c=>c.exitCode==null&&c.signalCode==null);
  async function ensureHub() {
    // فحص صحة سريع قبل إعادة الاستعمال (طلب محلي): عملية انهارت مع آخر طلب قد لا يصل حدث خروجها بعد، فلا
    // نعيد جلسة إلى محرك ميت. ننتظر خروجها قليلًا ليُسجَّل الانهيار (حجب libtorrent) ثم نبدأ غيره
    if(hub&&!hub.stopped&&hub.ready){
      const h=hub;
      if(hubAlive(h)&&await localJSON(h.api,'/',{auth:h.auth,timeout:1500}).then(()=>true,()=>false)&&hub===h&&!h.stopped)return h;
      await Promise.all([...h.children].map(c=>c.exitCode!=null||c.signalCode!=null?null:new Promise(done=>{const t=setTimeout(done,1500);c.once('exit',()=>{clearTimeout(t);done();});})));
      hubDied(h,'أغلق البرنامج المرفق');
    }
    if(hub&&!hub.stopped&&hub.ready)return hub;
    if(hub&&!hub.stopped&&hub.starting)return hub.starting;
    const h={children:new Set(),controller:new AbortController(),stopped:false,ready:false,refs:new Map(),sessions:new Set()};
    h.check=()=>{if(h.stopped||closed)throw cancelled();};
    hub=h;
    h.starting=(async()=>{
      const roots=fixedRoots?await fixedRoots:undefined;if(fixedRoots)fixedRoots=windowsFixedRoots();
      const chosen=await selectTorrentCacheRoot({userData,platform,...(roots?.length?{roots}:{})});h.check();
      h.root=chosen.root;h.available=chosen.available;
      h.cacheParent=await prepareTorrentCache(chosen.root,userData);h.check();
      h.dir=join(h.cacheParent,secret());await mkdir(h.dir,{recursive:true});h.check();
      h.auth=`vantara:${secret()}`;
      const env=cleanEnv();env.RQBIT_HTTP_BASIC_AUTH_USERPASS=h.auth;
      // جدول DHT المحفوظ (مثل dht.state في أندرويد). غير ويندوز (الاختبارات): داخل بيانات التطبيق لا في ~/.cache.
      if(platform!=='win32')env.XDG_CACHE_HOME=join(userData,'engine-state');
      h.kind=await launchEngine(h,h.dir,env,{auth:h.auth,signal:h.controller.signal},h.check,message=>hubDied(h,message));
      h.ready=true;h.starting=null;
      return h;
    })();
    try{return await h.starting;}
    catch(error){if(hub===h)hub=null;await stopHub(h);throw error;}
  }
  function hubDied(h,message) {
    if(h.stopped)return;
    if(hub===h)hub=null;
    for(const state of [...h.sessions])void fail(state,message);
    void stopHub(h);
  }
  async function stopHub(h) {
    if(!h||h.stopped&&h.stoppedTask)return h?.stoppedTask;
    h.stopped=true;h.controller.abort();
    for(const ref of h.refs.values())clearTimeout(ref.timer);
    h.stoppedTask=(async()=>{
      await Promise.all([...h.children].map(kill));
      // مجلده وحده: المجلد الأب مشترك مع المحرك التالي (بعد انهيار)، ويُحذف عند إغلاق التطبيق فقط
      if(h.dir)await rm(h.dir,{recursive:true,force:true}).catch(()=>{});
    })();
    return h.stoppedTask;
  }
  /**
   * تورنت لا يُشاهَد الآن (تسخين انتهى، أو دفء بعد الإغلاق): «خامل متصل» في libtorrent، لا يُطلب شيء والمشاركون يبقون.
   * pause كان يقطعهم، وlibtorrent لا يعيد الاتصال بالمشارك نفسه قبل min_reconnect_time: متابعة بعد التسخين 53 ث في
   * المحاكي مقابل 0.7–0.9 ث. rqbit (الرجوع) بلا idle: يبقى pause. يرجع true إن صار موقوفًا فعلًا.
   */
  async function idleTorrent(api,id,options){
    try{await localJSON(api,`/torrents/${id}/idle`,options);return false;}
    catch(error){if(options.signal?.aborted)throw error;await localJSON(api,`/torrents/${id}/pause`,options);return true;}
  }
  /** جلسة تستعمل تورنت المحرك: إن كان متوقفًا بانتظار الحذف يعود فورًا (التورنت الدافئ). */
  function hubRetain(state,id) {
    const h=state.hub;if(!h||!Number.isSafeInteger(id))return;
    let ref=h.refs.get(id);
    if(!ref){ref={n:0,timer:null,cooled:false};h.refs.set(id,ref);}
    clearTimeout(ref.timer);ref.timer=null;ref.n++;
    if(ref.cooled){ref.cooled=false;void localJSON(h.api,`/torrents/${id}/start`,{auth:h.auth,signal:h.controller.signal,body:'',timeout:5000}).catch(()=>{});}
    state.heldTorrent=id;
  }
  /** آخر مستخدم ترك التورنت: يتوقف الآن (لا ينزّل لأحد)، ويُحذف بملفه بعد مهلة الدفء. */
  function hubRelease(state) {
    const h=state.hub,id=state.heldTorrent;state.heldTorrent=null;
    if(!h||h.stopped||!Number.isSafeInteger(id))return;
    const ref=h.refs.get(id);if(!ref)return;
    ref.n=Math.max(0,ref.n-1);if(ref.n>0)return;
    const options={auth:h.auth,signal:h.controller.signal,body:'',timeout:5000};
    const drop=()=>{if(h.refs.get(id)!==ref||ref.n>0)return;h.refs.delete(id);void localJSON(h.api,`/torrents/${id}/delete`,{...options,timeout:15000}).catch(()=>{});};
    if(!(warmTorrentMs>0))return drop();
    ref.cooled=true;void idleTorrent(h.api,id,options).catch(()=>{});
    ref.timer=setTimeout(drop,warmTorrentMs);ref.timer.unref?.();
  }
  const startup=Promise.all(['torrent-cache','subtitle-cache'].map(name=>rm(join(userData,name),{recursive:true,force:true})))
    .then(()=>null,()=>new Error('تعذر تنظيف ملفات التورنت المتروكة؛ أغلق المحركات القديمة ثم حاول مجددًا'));
  const publish = event => { try { onEvent(event); } catch {} };
  function emit(state,event) { if (!state.stopped && current===state) publish({...event,session:state.session}); }
  function playbackState(state) {
    return {position:state.progress.position??0,duration:state.progress.duration??0,paused:state.mediaPaused===true,buffering:state.mediaBuffering===true};
  }
  function emitPlaybackState(state) {if(state.ready){const value=playbackState(state);state.budget?.update(value);emit(state,{type:'playback/state',...value});}}
  function assertSession(state) { if (state.stopped||(current!==state&&!isPrewarm(state))||closed) throw cancelled(); }
  async function cleanup(state) {
    if (state.cleanup) return state.cleanup;
    state.trace?.stop();state.stopped=true;state.budget?.dispose();state.resolveReady?.(false);state.resolveCommands?.(false);state.controller.abort();clearInterval(state.statsTimer);clearInterval(state.windowTimer);clearTimeout(state.firstFrameWatchdog);clearTimeout(state.subtitleGrace);
    for(const pending of state.pending.values()) {clearTimeout(pending.timer);pending.reject(cancelled());}state.pending.clear();
    state.socket?.destroy();
    const preview=state.preview;state.preview=null;
    const watched=state.resumePoint&&state.win&&state.infoHash?resumePoints.remember({infoHash:state.infoHash,fileIdx:state.win.index},state.resumePoint):null;
    state.cleanup=(async()=>{
      await watched;
      await preview?.close();
      if(state.proxy){state.proxy.closeAllConnections();await new Promise(resolve=>state.proxy.close(resolve));}
      await state.engineTask?.catch(()=>{});
      await state.bootstrapTask?.catch(()=>{});
      await Promise.all([...state.children].map(kill));
      // المحرك الدائم ليس للجلسة: تترك تورنتها (يبقى دافئًا ثم يُحذف) ولا تمس مجلده المشترك
      if(state.hub){hubRelease(state);state.hub.sessions.delete(state);}
      await Promise.all([...state.cacheRecorders??[]].map(recorder=>recorder.finish()));
      await state.videoSurface?.close();
      if(state.ipc&&platform!=='win32')await rm(state.ipc,{force:true}).catch(()=>{});
      if(state.cacheDir&&!state.hub)await rm(state.cacheDir,{recursive:true,force:true}).catch(()=>{});
      if(state.cacheParent&&!state.hub)await rm(state.cacheParent,{recursive:true,force:true}).catch(()=>{});
      await state.subtitleQueue;
      if(state.subtitleDir)await rm(state.subtitleDir,{recursive:true,force:true}).catch(()=>{});
      states.delete(state);
    })();
    return state.cleanup;
  }
  async function fail(state,message) {
    if(isPrewarm(state)){void dropPrewarm(state);return;}
    if(state.stopped||current!==state)return;
    state.failure=message;emit(state,{type:'playback/error',message});await cleanup(state);if(current===state)current=null;
  }
  async function requestResource({url,json=false,limit,timeout,...options}={}) {
    if(closed)throw new Error('أغلقت الخدمات');
    limit=bounded(limit,4*1024*1024,1,8*1024*1024);timeout=bounded(timeout,15000,100,60000);
    const controller=new AbortController();resourceControllers.add(controller);const timer=setTimeout(()=>controller.abort(),timeout);
    try {
      let request=validateResourceRequest({url,...options});
      // JSON:API (Kitsu لربط الأنمي بـTorrentio) يرفض application/json وحده بـ406؛ نقبل +json وأي نوع احتياطًا
      // MangaDex (واجهتها وخوادم صورها) ترفض هوية تشبه المتصفح وتقبل هوية التطبيق الصريحة؛ غيرها هوية متصفح حقيقي
      const host=new URL(request.url).hostname;
      const appAgent=/^(?:api|uploads)\.mangadex\.org$/i.test(host)||/\.mangadex\.network$/i.test(host);
      request.headers={accept:json?'application/json, application/*+json;q=0.9, */*;q=0.8':'*/*','user-agent':appAgent?'VANTARA/1.0 (+https://github.com/Meshal515/VANTARA)':sourceUserAgent,...request.headers};
      // مضيف طلب تحققًا قبل قليل: الطلب من جلسة المتصفح المخفي مباشرة (كوكي التحقق فيها، وطلب Node سيُرد مجددًا)
      const original={url:request.url,method:request.method,headers:{...request.headers},body:request.body,binary:request.binary,limit,timeout};
      const viaBrowser=()=>{browserHosts.set(host,Date.now()+BROWSER_HOST_MS);return browserFetch(original);};
      if(browserFetch&&!appAgent&&(browserHosts.get(host)??0)>Date.now())return await viaBrowser();
      for(let redirects=0;redirects<6;redirects++) {
        const response=await secureResponse(request.url,{headers:request.headers,method:request.method,body:request.body,signal:controller.signal,timeout,lookup});
        const status=response.statusCode;
        if(status>=300&&status<400&&response.headers.location&&request.follow) {
          response.destroy();
          const next=publicURL(new URL(response.headers.location,request.url).href);
          if(next.origin!==new URL(request.url).origin) {
            if([307,308].includes(status)&&request.body)throw new Error('توجيه بيانات المصدر لمضيف آخر غير مسموح');
            request.headers={accept:request.headers.accept,'user-agent':request.headers['user-agent']};
          }
          if(status===303||[301,302].includes(status)&&request.method==='POST'){request.method='GET';request.body=null;delete request.headers['content-type'];}
          request.url=next.href;continue;
        }
        const headers=Object.fromEntries(['content-type','x-videa-xs','location'].filter(k=>typeof response.headers[k]==='string').map(k=>[k,response.headers[k]]));
        if(request.binary) {
          const chunks=[];let size=0;
          for await(const chunk of response){size+=chunk.length;if(size>limit){response.destroy();throw new Error('حجم الصورة أكبر من الحد');}chunks.push(chunk);}
          const type=String(headers['content-type']??'').split(';')[0];
          if(!/^image\/(png|jpeg|webp|gif|avif)$/.test(type)) {
            // صورة الفصل نفسها خلف صفحة تحقق: من المتصفح المخفي كالصفحات
            if(browserFetch&&!appAgent&&challengePage({status,headers:response.headers,text:Buffer.concat(chunks).subarray(0,16*1024).toString('utf8')}))return await viaBrowser();
            throw new Error('المورد ليس صورة مدعومة');
          }
          return {base64:Buffer.concat(chunks).toString('base64'),contentType:type,status,url:request.url,headers};
        }
        const text=await readResponse(response,limit);
        if(browserFetch&&!appAgent&&challengePage({status,headers:response.headers,text})) {
          // صفحة تحقق: المتصفح المخفي يحلها ويكمل الطلب (كـWebView الـAPK). إن تعذّر بقيت الصفحة نفسها فيقول القارئ سببها
          try { return await viaBrowser(); } catch { browserHosts.delete(host); }
        }
        return {text,status,url:request.url,headers,location:response.headers.location??null};
      }
      throw new Error('عدد إعادة التوجيه أكبر من الحد');
    } catch(e) {
      if(e.message?.includes('رابط')||e.message?.includes('حد')||e.message?.includes('حجم')||e.message?.includes('توجيه'))throw e;
      // مهلة الطلب نفسها تقطع بإشارة الإلغاء، فكانت تظهر «ألغيت جلسة التشغيل» ولا جلسة هنا
      if(controller.signal.aborted&&!closed)throw new Error(`تعذر جلب مورد HTTPS: انتهت المهلة (${Math.round(timeout/1000)} ث) — ${new URL(url).hostname}`);
      throw new Error(`تعذر جلب مورد HTTPS: ${describeNetError(e)}`);
    }
    finally{clearTimeout(timer);resourceControllers.delete(controller);}
  }
  async function makeProxy(state, target, headers={}, torrent=false) {
    const token=secret(),origin=target?new URL(target).origin:null;
    const mapping=new Map();let counter=0;
    function mapped(url) { const id=String(counter++);mapping.set(id,url);return `http://127.0.0.1:${state.proxy.address().port}/${token}/${id}`; }
    const server=http.createServer(async(req,res)=>{
      if(state.stopped||!['GET','HEAD'].includes(req.method)) {res.writeHead(403);return res.end();}
      const match=new RegExp(`^/${token}/(\\d+)$`).exec(req.url);
      if(!match||!mapping.has(match[1])){res.writeHead(404);return res.end();}
      let url=mapping.get(match[1]), upstream;
      // التورنت: الرابط الحالي للمحرك (يتغيّر بعد إعادة البناء). قراءة من منطقة فُرّغت من القرص
      // تنتظر إعادة بناء التورنت من تلك النقطة، فلا تصل للمشغّل أصفار أبدًا.
      let start=rangeStart(req.headers.range),replay;
      const reader=torrent?{cursor:start,requestId:++state.rangeSequence,at:performance.now()}:null;
      if(reader)state.trace.record('http-range',{requestId:reader.requestId,rangeStart:start});
      if(reader){state.torrentReaders.set(reader,reader);state.latestDemand=reader;}
      const abort=new AbortController();req.once('close',()=>{if(!req.complete)abort.abort();});res.once('close',()=>abort.abort());
      if(reader)res.once('close',()=>{state.torrentReaders.delete(reader);if(state.latestDemand===reader)state.latestDemand=[...state.torrentReaders.values()].at(-1);});
      const demandBytes=(size,cursor)=>{
        if(!reader)return;reader.cursor=cursor;
        const mode=reader.source??'torrent';
        state.trace.once('http-first-byte',{bytes:size,waitMs:performance.now()-reader.at,mode});
        if(!reader.firstByte){reader.firstByte=true;const waitMs=performance.now()-reader.at;state.rangeWaitMs=(state.rangeWaitMs??0)+waitMs;state.trace.record('range-first-byte',{requestId:reader.requestId,cursor,waitMs,mode});if(mode==='torrent'&&waitMs>=50)void traceRangeWait(state,reader.requestId);}
        if(mode==='cache')state.cacheBytesRead=(state.cacheBytesRead??0)+size;
        else state.trace.once('first-useful-piece',{requestedPiece:Math.floor(((state.win?.fileOffset??0)+cursor-size)/(state.win?.pieceLength||1))});
        if(state.latestDemand===reader){state.demandFlowAt=Date.now();if(state.win)state.win.readPos=cursor;}
      };
      const parentAbort=()=>abort.abort();state.controller.signal.addEventListener('abort',parentAbort,{once:true});
      try {
        if(torrent){
          if(state.replayEntry){
            reader.source='cache';
            replay=await sendReplayPrefix({entry:state.replayEntry,req,res,signal:abort.signal,onBytes:demandBytes});
            if(replay.complete)return;
            start=replay.cursor;reader.cursor=start;
          }
          await state.engineTask;
          assertSession(state);
          if(state.evictionBarrier)await state.evictionBarrier;
          if(readNeedsRebuild(start,state.win?.evictedTo??0))await rebuild(state);
          url=state.streamUrl;
          reader.source='torrent';
        }
        let requestHeaders={};
        if(req.headers.range&&/^bytes=\d*-\d*(?:,\d*-\d*)*$/.test(req.headers.range))requestHeaders.Range=req.headers.range;
        if(torrent){
          if(replay?.sent)requestHeaders.Range=`bytes=${start}-${replay.range.end}`;
          requestHeaders.Authorization=`Basic ${Buffer.from(state.auth).toString('base64')}`;
          // DeepTrace: المحرك يسجّل انتظار هذا الطلب برقمه (vantara-torrent: x-vantara-request)
          requestHeaders['x-vantara-request']=String(reader.requestId);
          // rqbit يرد 500 «invalid state: initializing» حتى يفتح تخزين الملف (ثوانٍ بعد الإضافة، خاصة في حزم المواسم).
          // نعيد الطلب بدل تمرير نص الخطأ إلى mpv، فهو يقرأه كفيديو ويفشل فورًا.
          const notReadyUntil=performance.now()+30000;
          for(;;){
            upstream=await new Promise((resolve,reject)=>{const r=http.get(url,{headers:requestHeaders,signal:abort.signal},resolve);r.on('error',reject);r.setTimeout(120000,()=>r.destroy(new Error('مهلة الفيديو')));});
            if(upstream.statusCode<500)break;
            upstream.resume();
            if(performance.now()>notReadyUntil)throw new Error('محرك التورنت لم يجهز الملف');
            state.trace.once('engine-file-initializing',{status:upstream.statusCode});
            await sleep(250,abort.signal);assertSession(state);
            url=state.streamUrl;
          }
          if(replay?.sent&&(upstream.statusCode!==206||!String(upstream.headers['content-range']??'').startsWith(`bytes ${start}-`)))throw new Error('Invalid torrent continuation');
        } else {
          for(let redirects=0;;redirects++){
            const u=new URL(url);requestHeaders={...(u.origin===origin?headers:{}),...requestHeaders,'Accept-Encoding':'identity'};
            // Rebuild each hop: origin-scoped credentials must never persist.
            if(u.origin!==origin)requestHeaders={...(req.headers.range?{Range:req.headers.range}:{}),'Accept-Encoding':'identity'};
            upstream=await secureResponse(url,{headers:requestHeaders,signal:abort.signal,timeout:60000,lookup});
            if(upstream.statusCode<300||upstream.statusCode>=400)break;
            if(redirects>=4||!upstream.headers.location){upstream.destroy();throw new Error('إعادة توجيه غير صالحة');}
            const next=new URL(upstream.headers.location,url);upstream.destroy();publicURL(next.href);url=next.href;
          }
        }
        const contentType=String(upstream.headers['content-type']??'application/octet-stream');
        const playlist=!torrent && (/mpegurl/i.test(contentType)||/\.m3u8(?:\?|$)/i.test(url));
        if(playlist){
          const text=await readResponse(upstream,2*1024*1024);
          const remap=value=>mapped(publicURL(new URL(value,url).href).href);
          const rewritten=text.split(/\r?\n/).map(line=>line.startsWith('#')?line.replace(/URI="([^"]+)"/g,(_all,value)=>`URI="${remap(value)}"`):line.trim()?remap(line.trim()):line).join('\n');
          res.writeHead(upstream.statusCode,{'content-type':contentType,'cache-control':'no-store'});res.end(req.method==='HEAD'?undefined:rewritten);
        } else {
          if(!torrent&&/dash\+xml/i.test(contentType))throw new Error('DASH غير مدعوم');
          const responseHeaders={'content-type':contentType,'cache-control':'no-store'};
          for(const key of ['content-length','content-range','accept-ranges'])if(upstream.headers[key])responseHeaders[key]=upstream.headers[key];
          if(!res.headersSent){
            res.writeHead(upstream.statusCode,responseHeaders);
            if(torrent){
              // rqbit can describe a Range before its first piece is ready.
              // Node otherwise buffers these headers until the first body byte.
              res.flushHeaders();
              const end=/^bytes \d+-(\d+)\//.exec(String(upstream.headers['content-range']??''));
              state.trace.record('http-headers',{requestId:reader.requestId,rangeStart:start,...(end?{rangeEnd:Number(end[1])}:{}),waitMs:performance.now()-reader.at});
            }
          }
          if(req.method==='HEAD'){upstream.destroy();res.end();}else {
            if(torrent&&state.win){let sent=0;upstream.on('data',c=>{sent+=c.length;demandBytes(c.length,start+sent);});}
            if(torrent&&state.replayEntry&&[200,206].includes(upstream.statusCode)){
              const actual=upstream.statusCode===206?Number(/^bytes (\d+)-/.exec(String(upstream.headers['content-range']??''))?.[1]):0;
              if(Number.isSafeInteger(actual)&&actual===start){
                const recorder=createReplayRecorder(state.replayEntry,actual);state.cacheRecorders.add(recorder);
                upstream.on('data',bytes=>recorder.append(bytes));
                const finish=()=>{void recorder.finish().finally(()=>state.cacheRecorders.delete(recorder));};
                upstream.once('end',finish);upstream.once('close',finish);res.once('close',finish);
              }
            }
            upstream.once('error',()=>res.destroy());upstream.once('aborted',()=>res.destroy());upstream.pipe(res);
          }
        }
      }catch{upstream?.destroy();if(!res.headersSent){res.writeHead(502);res.end();}else res.destroy();}
      finally{state.controller.signal.removeEventListener('abort',parentAbort);}
    });
    state.proxy=server;
    await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});
    assertSession(state);return mapped(target);
  }
  async function engine(state,candidate) {
    state.trace.record('engine-start');
    emit(state,{type:'playback/stage',stage:'engine-start'});
    const warm=Boolean(hub?.ready&&!hub.stopped);
    const h=await ensureHub();assertSession(state);
    state.hub=h;h.sessions.add(state);
    state.api=h.api;state.auth=h.auth;state.cacheDir=h.dir;state.engineKind=h.kind;state.engineReady=true;
    const chosen={root:h.root,available:h.available};
    emit(state,{type:'playback/stage',stage:'cache-selected',volume:chosen.root,availableBytes:Number(chosen.available)});
    const options={auth:state.auth,signal:state.controller.signal};
    // من بدأ المحرك يرى انتقاله للاحتياط في مراحله وتشخيصه
    if(!warm&&h.fallbackFrom){state.trace.record('engine-fallback');emit(state,{type:'playback/stage',stage:'engine-fallback',from:h.fallbackFrom,to:h.kind});}
    // المحرك الدائم كان جاهزًا (لا تشغيل عملية ولا تحميل DHT): يظهر في التشخيص «cache» لا «cold»
    state.trace.record('engine-ready',{mode:warm?'cache':'cold'});
    // DeepTrace: ما بُني معه المحرك المحمَّل فعلًا (لا ما في المستودع)، مرة لكل محرك. rqbit بلا build: لا شيء
    if(h.kind==='libtorrent'){
      h.buildInfo??=localJSON(h.api,'/',{auth:h.auth,timeout:1500}).then(r=>r?.build??null,()=>null);
      const b=await h.buildInfo;assertSession(state);
      if(b)state.trace.record('engine-build',{patched:b.patched?1:0,readHints:b.read_hints?1:0,stallCapMs:b.stall_cap_ms,hedgeMs:b.hedge_ms,earlyReadMb:b.early_read_mb,reconnectS:b.reconnect_s,criticalPieces:b.critical_pieces});
    }
    emit(state,{type:'playback/stage',stage:'engine-ready',engine:h.kind});

    emit(state,{type:'playback/stage',stage:'metadata'});
    state.trace.record('magnet-metadata-start');
    // rqbit validates only_files against the resolved metadata BEFORE opening
    // storage. A known index can therefore use one managed add: resolving a
    // list_only magnet first would throw away its metadata peer receiver.
    let added=null,metadata;
    if(torrentMetadataStrategy==='direct-index'&&candidate.fileIdx!=null){
      state.win={index:candidate.fileIdx,magnet:candidate.magnet,peers:[]};
      added=await addTorrent(state,options,'');
      metadata=added;
    }else{
      metadata=await getTorrentMetadata(
        ()=>localJSON(state.api,'/torrents?list_only=true',{...options,body:candidate.magnet,timeout:45000}),
        ms=>sleep(ms,state.controller.signal),()=>assertSession(state));
    }
    assertSession(state);
    state.trace.record('magnet-metadata-complete');
    if(metadata.details?.info_hash?.toLowerCase()!==candidate.infoHash)throw new Error('هوية التورنت لا تطابق النتيجة');
    state.infoHash=candidate.infoHash;
    const index=selectTorrentFile(metadata.details.files,candidate);
    state.trace.record('file-selected',{fileIdx:index,fileBytes:Number(metadata.details.files[index]?.length)});
    emit(state,{type:'playback/stage',stage:'file-selected',fileIdx:index,bytes:metadata.details.files[index]?.length});
    let storage;
    try { storage=await fs.statfs(state.cacheDir,{bigint:true}); }
    catch { throw new Error('تعذر التحقق من المساحة المتاحة لملف التورنت؛ اختر مصدرًا آخر'); }
    assertSession(state);
    validateTorrentStorage(metadata.details.files[index],storage.bavail*storage.bsize);
    // نافذة متحركة: قدّام بقدر المساحة، 50 ث ورا، والباقي يُفرّغ من القرص (torrent-window.mjs)
    const files=metadata.details.files;
    const fileOffset=files.slice(0,index).reduce((sum,f)=>sum+(Number(f.length)||0),0);
    const totalBytes=files.reduce((sum,f)=>sum+(Number(f.length)||0),0);
    const totalPieces=Number(metadata.details.total_pieces)||0;
    state.win={index,magnet:candidate.magnet,peers:initialPeers(metadata.seen_peers),fileLength:Number(files[index].length),fileOffset,totalPieces,pieceLength:pieceLengthOf(totalBytes,totalPieces),evictedTo:0,paused:false,readPos:null,filePath:null};
    // التحقق من المساحة والهوية يسبق بدء التنزيل. هذه أول عملية ذات أثر جانبي
    // ولا نكررها تلقائيًا كي لا يُضاف التورنت مرتين بعد فقدان الرد.
    if(!added)added=await addTorrent(state,options,'');assertSession(state);
    traceMetadata(state,added);
    if(!Number.isSafeInteger(added.id)||added.id<0)throw new Error('لم يسجل المحرك ملف التورنت');
    adopt(state,added);
    if(state.replayStore){
      state.replayEntry??=await state.replayStore.remember({root:chosen.root,infoHash:candidate.infoHash,fileIdx:index,fileLength:Number(files[index].length),filename:basename(String(files[index].name).replaceAll('\\','/'))});
      assertSession(state);
    }
    // Every rqbit HTTP reader contributes a 32 MiB priority window. Let mpv's
    // actual container Range requests drive demand rather than competing with
    // speculative head/tail readers. Retain the old strategy for measured A/B.
    if(torrentWarmup==='both')warmEdges(state);
    if(torrentWarmup==='container')state.bootstrapTask=warmContainerIndex(state,files[index].name);
    emit(state,{type:'playback/stage',stage:'downloading'});
    state.statsTimer=setInterval(async()=>{
      if(state.statsPending||state.stopped||state.rebuilding)return;state.statsPending=true;
      try{const stats=await localJSON(state.api,`/torrents/${state.torrentId}/stats/v1`,{...options,timeout:2000});const speed=stats.live?.download_speed?.mbps,peers=stats.live?.snapshot?.peer_stats?.live,seeds=stats.live?.snapshot?.peer_stats?.seeds;
        const snapshot=stats.live?.snapshot,range=state.latestDemand;
        state.trace.record('torrent-sample',{knownPeers:snapshot?.peer_stats?.seen,connectedPeers:peers,speedBytes:Number.isFinite(speed)?speed*1024*1024:undefined,checkedBytes:snapshot?.downloaded_and_checked_bytes,checkedPieces:snapshot?.downloaded_and_checked_pieces,requestedPiece:range?Math.floor((state.win.fileOffset+range.cursor)/(state.win.pieceLength||1)):undefined,cursor:range?.cursor,cacheBytesRead:state.cacheBytesRead??0});
        if(peers>0)state.trace.once('peer-connected');
        // الخيار B: تحقق قطعة سُلّم منها قبل التحقق فشل. المحرك صار موثقًا فقط لهذا التورنت، وما سُلّم قبل الفشل لا
        // يُسترجع: يعاد تحميل mpv من الموضع نفسه ببيانات موثقة (كما PlayerActivity.recoverVerified في أندرويد)
        const earlyFailures=Number(stats.vantara?.early_failures);
        if(Number.isFinite(earlyFailures)&&earlyFailures>(state.earlyFailures??0)){state.earlyFailures=earlyFailures;void reloadVerified(state);}
        emit(state,{type:'playback/progress',...state.progress,...(Number.isFinite(speed)?{downloadSpeed:speed*1024*1024}:{}),...(Number.isFinite(peers)?{peers}:{}),...(Number.isFinite(seeds)?{seeds}:{})});
      }catch{}finally{state.statsPending=false;}
    },1000);
    state.windowTimer=setInterval(()=>{void windowTick(state);},windowTickMs);
    return state.streamUrl;
  }
  /** إعادة تحميل mpv عند الموضع الحالي وحالته (موقوف/يعمل) بعد فشل تحقق قطعة قُرئت مبكرًا. */
  async function reloadVerified(state){
    if(state.stopped||current!==state||!state.streamUrl)return;
    let seconds=null;
    try{seconds=await ipcCommand(state,['get_property','time-pos']);}catch{}
    if(state.stopped||current!==state)return;
    const at=Number.isFinite(seconds)&&seconds>=0?seconds:0;
    state.trace.record('early-failure-reload',{position:Math.round(at*1000)});
    emit(state,{type:'playback/retrying',message:'قطعة لم يكتمل تحققها: نعيد التشغيل من بيانات موثقة'});
    void ipcCommand(state,['loadfile',state.streamUrl,'replace',-1,`start=${at},pause=${state.mediaPaused?'yes':'no'}`]).catch(()=>{});
  }
  /**
   * يشغّل محرك التورنت وينتظر واجهته: libtorrent أولًا ثم rqbit احتياطًا (engineOrder). لكل محرك
   * محاولتان كما كان rqbit: بجدول DHT المحفوظ ثم بدونه وبمنافذ جديدة. محرك لا يجيب خلال مهلته
   * يُنهى ويُجرَّب التالي؛ الانتقال يظهر في مراحل التشغيل (engine-fallback) ولا يكسر التجربة.
   */
  async function launchEngine(state,dir,env,options,check=()=>assertSession(state),onDied=message=>void fail(state,message)) {
    const order=engineOrder({binaries,libtorrentBlockedUntil});
    if(!order.length)throw new Error('لا يوجد محرك تورنت مرفق');
    let lastError=null;
    for(const kind of order){
      for(const dhtPersistence of kind==='rqbit'?[true,false]:[true]) {
        const apiPort=await port();let listenPort=await peerPort();
        while(listenPort===apiPort)listenPort=await peerPort();
        check();
        state.api=`http://127.0.0.1:${apiPort}`;
        let exited=false;
        const args=kind==='libtorrent'
          ?libtorrentArgs({apiPort,listenPort,dir,stateDir:join(userData,'engine-state','libtorrent'),testPeer:torrentTestPeer})
          :engineArgs({apiPort,listenPort,dir,dhtPersistence});
        const processChild=child(state,kind==='libtorrent'?binaries.libtorrent:binaries.rqbit,args,env,message=>{
          if(state.engineReady&&state.engineKind===kind)onDied(message);
          else exited=true;
        });
        // الانهيار بعد الجاهزية يُرصد من خروج العملية نفسها: طلب HTTP المقطوع قد يُنهي الجلسة قبل وصول حدث
        // الخروج، فلا يكفي مسار fail (لا يُستدعى بعد إيقاف الجلسة).
        // إنهاؤنا المقصود يصل دائمًا بإشارة (SIGTERM/SIGKILL؛ libuv ينقلها على ويندوز أيضًا)، والانهيار رمز خروج بلا إشارة.
        if(kind==='libtorrent')processChild.once('exit',(code,signal)=>{if(state.engineKind==='libtorrent'&&signal==null&&code!==0)libtorrentBlockedUntil=Date.now()+10*60*1000;});
        const deadline=Date.now()+(kind==='libtorrent'?10000:15000);
        while(!exited){
          check();
          try{
            const info=await firstAnswer(signal=>localJSON(state.api,'/',{...options,signal,timeout:1000}),()=>exited,options.signal);
            if(exited)break;
            // منفذ مأخوذ بخادم آخر لا يُعدّ محركنا: libtorrent يعلن نفسه صراحة
            if(kind==='libtorrent'&&info?.engine!=='libtorrent')throw new Error('ليس محرك libtorrent');
            state.engineReady=true;state.engineKind=kind;
            state.trace?.record('engine-kind',{engine:kind});
            emit(state,{type:'playback/stage',stage:'engine-ready',engine:kind});
            return kind;
          }catch(error){
            if(Date.now()>deadline){exited=true;lastError=error;break;}
            if(!exited)await sleep(50,state.controller.signal);
          }
        }
        // لم يجهز: أنهِ هذه العملية تحديدًا قبل تجربة غيرها (لا محركان على القرص نفسه)
        state.children.delete(processChild);
        await kill(processChild);
        check();
      }
      if(kind==='libtorrent'&&order.includes('rqbit')){
        state.fallbackFrom='libtorrent';
        state.trace?.record('engine-fallback',{from:'libtorrent',to:'rqbit'});
        emit(state,{type:'playback/stage',stage:'engine-fallback',from:'libtorrent',to:'rqbit'});
      }
    }
    throw new Error('لم يبدأ محرك التورنت'+(lastError?.message?`: ${lastError.message}`:''));
  }
  /**
   * محرك التورنت وجدول DHT من لحظة فتح صفحة عمل، كـTorrentEngine.warmUp في أندرويد: لا يضيف تورنت ولا ينزّل شيئًا. كان على ويندوز
   * يبدأ مع الضغط على التشغيل: عملية جديدة تُفحص وتُحمَّل، ثم بحث عن المشاركين من الصفر.
   */
  async function warmTorrent() {
    if(closed||hub?.ready&&!hub.stopped)return {warm:Boolean(hub?.ready)};
    try{const startupError=await startup;if(startupError||closed)return {warm:false};await ensureHub();return {warm:true};}catch{return {warm:false};}
  }
  /**
   * إضافة التنزيل الفعلية. rqbit لا يحتفظ بنتيجة list_only فيحل المغناطيس مرة ثانية؛ مع initial_peers
   * يتصل فورًا بمن أعطوه البيانات قبل ثوانٍ بدل بحث DHT/متتبّعات جديد. رفض 400 مع المشاركين يعاد مرة
   * واحدة بدونهم: خطأ صيغة الاستعلام يُرفض قبل تسجيل أي تورنت، وإن سُجّل فـrqbit يرد بنفس الرقم.
   */
  // DeepTrace: أسماء علامات المحرك وأسباب الانتظار إلى حقول سجل البدء الرقمية (startup-trace يرفض غيرها)
  const META_MARKS={"metadata": "metadataMs", "peer-known": "peerKnownMs", "peer-connected": "peerConnectedMs", "tracker-announce": "trackerAnnounceMs", "tracker-reply": "trackerReplyMs", "dht-reply": "dhtReplyMs", "tracker-error": "trackerErrorMs", "first-block": "firstBlockMs"};
  const WAIT_REASONS={"no-peer-known": "noPeerKnownMs", "no-peer-connected": "noPeerConnectedMs", "piece-not-requested": "notRequestedMs", "block-not-requested": "notRequestedMs", "all-peers-choking": "chokedMs", "block-requested": "requestedMs", "disk-write": "diskWriteMs", "piece-verify": "verifyMs", "early-gap": "earlyGapMs", "piece-read": "pieceReadMs", "unsampled": "unsampledMs", "unknown": "unknownMs"};
  /** كيف وصلت Metadata (من رد الإضافة نفسه، بلا طلب إضافي): متى عُرف أول مشارك واتصل ورد المتتبع وDHT. */
  function traceMetadata(state,reply){
    const tl=reply?.vantara?.timeline;if(!tl||typeof tl!=='object')return;
    const fields={adds:tl.adds,trackerReplies:tl.tracker_replies,trackerPeers:tl.tracker_peers,trackerErrors:tl.tracker_errors,dhtReplies:tl.dht_replies,dhtPeers:tl.dht_peers};
    for(const [mark,key] of Object.entries(META_MARKS))if(Number.isFinite(tl.marks?.[mark]))fields[key]=tl.marks[mark];
    state.trace.record('engine-metadata',{...fields,mode:tl.adds>1?'reused':'cold'});
  }
  /** على ماذا انتظر طلب HTTP (من المحرك بحالة libtorrent، خارج المسار الحرج): مجموع كل انتظاراته مقسومًا على أسبابها. */
  async function traceRangeWait(state,requestId){
    if(state.engineKind!=='libtorrent'||!Number.isSafeInteger(state.torrentId))return;
    try{
      const diag=await localJSON(state.api,`/torrents/${state.torrentId}/diag`,{auth:state.auth,signal:state.controller.signal,timeout:3000});
      const mine=(Array.isArray(diag?.waits)?diag.waits:[]).filter(w=>w?.request===requestId);
      if(!mine.length||state.stopped)return;
      const fields={requestId,waits:mine.length,piece:mine[0].piece,totalMs:0};
      for(const w of mine){fields.totalMs+=Number(w.total_ms)||0;for(const [reason,ms] of Object.entries(w.by_reason??{})){const key=WAIT_REASONS[reason];if(key&&Number.isFinite(ms))fields[key]=(fields[key]??0)+ms;}}
      for(const k of Object.keys(fields))if(typeof fields[k]==='number')fields[k]=Math.round(fields[k]);
      state.trace.record('range-wait',fields);
    }catch{}
  }
  async function addTorrent(state,options,extra) {
    const w=state.win,base=`/torrents?only_files=${w.index}${extra}`;
    const request=peers=>localJSON(state.api,peers.length?`${base}&initial_peers=${encodeURIComponent(peers.join(','))}`:base,{...options,body:w.magnet,timeout:120000});
    if(!w.peers.length)return request([]);
    try{return await request(w.peers);}
    catch(error){if(error?.status!==400)throw error;assertSession(state);w.peers=[];return request([]);}
  }
  /**
   * مثل الـAPK (TorrentEngine: «Container index lives at the head or the tail»): فهرس الحاوية في أول
   * الملف أو آخره، وmpv لا يعرض أول إطار قبل قراءته. نطلب الطرفين فور إضافة التورنت فيعطيهما rqbit
   * أولوية القارئ، بدل أن ينتظر المشغل حتى يطلب آخر الملف ثم يبدأ تنزيله من الصفر.
   */
  function warmEdges(state) {
    const w=state.win,size=w.fileLength;if(!(size>0)||!state.streamUrl)return;
    const span=Math.min(8*1024*1024,Math.max(1024*1024,Math.ceil(size*0.002)));
    const ranges=[`bytes=0-${Math.min(size,span)-1}`];
    if(size>span*2)ranges.push(`bytes=${size-span}-${size-1}`);
    for(const range of ranges){
      const req=http.get(state.streamUrl,{headers:{Range:range,Authorization:`Basic ${Buffer.from(state.auth).toString('base64')}`},signal:state.controller.signal},res=>{res.on('data',()=>{});res.on('error',()=>{});});
      req.on('error',()=>{});req.setTimeout(180000,()=>req.destroy());
    }
  }
  async function warmContainerIndex(state,filename) {
    const w=state.win;
    if(!/\.mp4$/i.test(String(filename))||!w.filePath)return;
    const deadline=performance.now()+8000;
    try{
      while(!state.stopped&&!state.ready&&performance.now()<deadline){
        let file,hint;
        try{
          const stat=await fs.lstat(w.filePath);
          if(stat.isSymbolicLink()||!stat.isFile())return;
          file=await fs.open(w.filePath,'r');
          hint=await inspectMp4Index(async(position,length)=>{
            const bytes=Buffer.alloc(length);const result=await file.read(bytes,0,length,position);return bytes.subarray(0,result.bytesRead);
          },w.fileLength,w.pieceLength);
        }catch(error){if(error.code!=='ENOENT')return;}
        finally{await file?.close();}
        if(state.stopped||state.ready)return;
        if(hint?.state==='none')return;
        if(hint?.state==='index'){
          state.trace.once('container-index-request',{rangeStart:hint.offset});
          const req=http.get(state.streamUrl,{headers:{Range:`bytes=${hint.offset}-${hint.offset}`,Authorization:`Basic ${Buffer.from(state.auth).toString('base64')}`},signal:state.controller.signal},res=>{res.resume();res.on('error',()=>{});});
          state.bootstrapRequest=req;req.on('error',()=>{});req.setTimeout(30000,()=>req.destroy());
          return;
        }
        await sleep(100,state.controller.signal);
      }
    }catch{ /* Hints are optional; normal verified HTTP reads remain authoritative. */ }
  }
  /** يسجّل تورنتًا مضافًا: رقمه ورابط بثه ومسار ملفه على القرص. */
  function adopt(state,added) {
    const w=state.win;
    state.torrentId=added.id;
    if(state.heldTorrent!==added.id){hubRelease(state);hubRetain(state,added.id);}
    state.streamUrl=`${state.api}/torrents/${added.id}/stream/${w.index}`;
    const folder=added.details?.output_folder??added.output_folder;
    const file=added.details?.files?.[w.index];
    const parts=Array.isArray(file?.components)&&file.components.length?file.components:file?.name?[file.name]:null;
    w.filePath=folder&&parts?join(String(folder).replace(/^\\\\\?\\/,''),...parts.map(String)):null;
    // لا نفرّغ خارج مجلد الجلسة أبدًا (ويندوز: لا فرق بين الحروف الكبيرة والصغيرة)
    if(w.filePath&&!insideDir(w.filePath,state.cacheDir,platform))w.filePath=null;
    w.evictedTo=0;w.paused=false;w.readPos=null;
  }
  /**
   * رجوع لجزء فُرّغ: نحذف التورنت (وملفه) ونضيفه من جديد، فيبدأ rqbit من موضع القراءة
   * بأولوية البث. يُستدعى من الوكيل قبل الرد على الطلب؛ طلبات متزامنة تنتظر نفس البناء.
   */
  function rebuild(state) {
    if(state.rebuilding)return state.rebuilding;
    const options={auth:state.auth,signal:state.controller.signal};
    state.rebuilding=(async()=>{
      emit(state,{type:'playback/retrying',message:'رجعت لجزء حُذف من الكاش لتوفير المساحة؛ نعيد تنزيله من هنا'});
      // الحذف هنا مقصود (إعادة البناء من موضع القراءة): لا يبقى له مرجع دافئ
      if(state.hub&&Number.isSafeInteger(state.heldTorrent)){const ref=state.hub.refs.get(state.heldTorrent);if(ref){clearTimeout(ref.timer);state.hub.refs.delete(state.heldTorrent);}state.heldTorrent=null;}
      await localJSON(state.api,`/torrents/${state.torrentId}/delete`,{...options,body:'',timeout:15000}).catch(()=>{});
      assertSession(state);
      const added=await addTorrent(state,options,'&overwrite=true');
      assertSession(state);
      if(!Number.isSafeInteger(added.id)||added.id<0)throw new Error('لم يسجل المحرك ملف التورنت');
      adopt(state,added);
    })().finally(()=>{state.rebuilding=null;});
    return state.rebuilding;
  }
  /** نبضة النافذة: تفريغ ما خلف المشاهدة، وإيقاف/استئناف التنزيل حسب المساحة الحرة. */
  async function windowTick(state) {
    const w=state.win;
    if(!w||state.stopped||state.windowBusy||state.rebuilding||state.prewarming)return;
    state.windowBusy=true;
    const options={auth:state.auth,signal:state.controller.signal};
    try {
      const freeBytes=Number(await cacheFreeBytes(state.cacheDir));
      let forwardCacheBytes=null;
      if(state.ready&&state.socket&&!state.socket.destroyed){
        try{const cache=await ipcCommand(state,['get_property','demuxer-cache-state']);const fw=Number(cache?.['fw-bytes']);if(Number.isFinite(fw))forwardCacheBytes=fw;}catch{}
      }
      // موضع المتابعة للتسخين القادم (resume-points.mjs)؛ أثناء القفز readPos وذاكرة المشغّل من موضعين مختلفين
      if(state.seekTarget==null&&state.mediaBuffering!==true)state.resumePoint=resumePoint({readPos:w.readPos,forwardCacheBytes,positionMs:state.progress.position,durationMs:state.progress.duration,fileLength:w.fileLength})??state.resumePoint;
      const positionSeconds=Number.isFinite(state.progress.position)?state.progress.position/1000:null;
      const durationSeconds=Number.isFinite(state.progress.duration)?state.progress.duration/1000:null;
      let contiguousEnd=null;
      try{
        const {bits}=await localBitfield(state.api,`/torrents/${state.torrentId}/haves`,options);
        const from=w.readPos!=null&&forwardCacheBytes!=null?Math.max(0,w.readPos-forwardCacheBytes):positionSeconds!=null&&durationSeconds>0?positionSeconds/durationSeconds*w.fileLength:null;
        contiguousEnd=contiguousEndFrom(bits,w,from);
      }catch{}
      if(state.stopped||state.rebuilding||state.seekTarget!=null)return;
      const plan=planWindow({fileLength:w.fileLength,fileOffset:w.fileOffset,pieceLength:w.pieceLength,durationSeconds,positionSeconds,
        readPos:w.readPos,forwardCacheBytes,contiguousEnd,evictedTo:w.evictedTo,freeBytes,paused:w.paused,buffering:state.mediaBuffering===true,limits:windowLimits});
      state.reachedEnd=Number.isFinite(contiguousEnd)&&contiguousEnd>=w.fileLength;
      if(plan.evictTo!=null&&w.filePath){
        // Publish the barrier before awaiting disk I/O. A new Range must see
        // the committed eviction boundary before using rqbit's old have bits.
        let finish;state.evictionBarrier=new Promise(resolve=>finish=resolve);
        try{
          const end=safeEvictionEnd(plan.evictTo,state.torrentReaders.values(),w.pieceLength,w.fileOffset);
          if(end>w.evictedTo&&await puncher.punch(w.filePath,0,end))w.evictedTo=end;
        }finally{finish();state.evictionBarrier=null;}
      }
      if(plan.action==='pause'&&!w.paused){await localJSON(state.api,`/torrents/${state.torrentId}/pause`,{...options,body:'',timeout:5000});w.paused=true;}
      else if(plan.action==='resume'&&w.paused){await localJSON(state.api,`/torrents/${state.torrentId}/start`,{...options,body:'',timeout:5000});w.paused=false;}
      if(plan.fail)return void fail(state,plan.fail);
      emit(state,{type:'playback/cache',freeBytes,evictedBytes:w.evictedTo,downloadPaused:w.paused,...(plan.aheadSeconds!=null?{aheadSeconds:Math.round(plan.aheadSeconds)}:{})});
    } catch { /* نبضة فاشلة لا تُسقط المشاهدة؛ التالية تحاول */ }
    finally {state.windowBusy=false;}
  }
  function ipcCommand(state,command) {
    assertSession(state);
    if(!state.socket||state.socket.destroyed) return Promise.reject(new Error('المشغل غير متصل'));
    const request_id=++state.requestId;
    return new Promise((resolve,reject)=>{
      const timer=setTimeout(()=>{state.pending.delete(request_id);reject(new Error('انتهت مهلة أمر المشغل'));},5000);
      state.pending.set(request_id,{resolve,reject,timer});
      state.socket.write(JSON.stringify({command,request_id})+'\n',error=>{if(error){clearTimeout(timer);state.pending.delete(request_id);reject(new Error('تعذر إرسال أمر المشغل'));}});
    });
  }
  /**
   * `address`: وعد بالعنوان. عملية المشغّل وقناته تبدآن الآن والمحرك يجهز معهما، ويُحمَّل الملف حين يُعرف عنوانه. كان المشغّل ينتظر
   * المحرك وبيانات التورنت كاملة ثم يبدأ من الصفر (المالك، 1 يناير 2027: 15 ثانية على ويندوز، وأقل من ثانيتين على جواله).
   */
  async function player(state,address,title,position,pause) {
    state.trace.record('player-start');
    state.thumbs=new Map();
    if(videoHost){state.videoSurface=await videoHost.acquire(state.session,state.controller.signal);assertSession(state);}
    if(state.videoSurface&&!/^\d{1,20}$/.test(state.videoSurface.windowId))throw new Error('مقبض نافذة الفيديو غير صالح');
    state.ipc=platform==='win32'?`\\\\.\\pipe\\vantara-${secret()}`:join(tmpdir(),`vantara-${secret()}.sock`);
    // Keep MPV's *packet* cache in RAM, separate from rqbit's disk cache.
    // Target about a minute ahead, but cap bytes to protect low-memory PCs.
    const freeMemory=freemem();
    const aheadMiB=freeMemory<2*1024**3?128:freeMemory<6*1024**3?256:512;
    const behindMiB=freeMemory<2*1024**3?32:freeMemory<6*1024**3?64:128;
    const args=['--no-config','--idle=yes','--terminal=no','--force-window=yes','--keep-open=yes','--cache=yes','--cache-on-disk=no',`--cache-pause-wait=${START_CACHE_WAIT_SECONDS}`,`--demuxer-max-bytes=${aheadMiB}MiB`,`--demuxer-max-back-bytes=${behindMiB}MiB`,'--hwdec=auto-safe','--input-default-bindings=yes','--sub-auto=no','--sub-ass-style-overrides=Encoding=-1',...(subtitleFonts?[`--sub-fonts-dir=${subtitleFonts}`]:[]),...mpvLanguages(state.tune),`--input-ipc-server=${state.ipc}`,`--title=${String(title??'VANTARA').replace(/[\x00-\x1f\x7f]/g,' ').slice(0,300)}`,`--start=${position/1000}`,`--pause=${pause?'yes':'no'}`];
    if(state.videoSurface)args.push(`--wid=${state.videoSurface.windowId}`,'--osc=no','--input-cursor=no');
    if(state.clip)args.push('--demuxer-max-bytes=48MiB',`--cache-secs=${state.clip.cacheSeconds}`,...(state.clip.end>position?[`--end=${state.clip.end/1000}`]:[]));
    state.fullCache={bytes:`${aheadMiB}MiB`};
    if(state.videoSurface&&inputConf)args.push(`--input-conf=${inputConf}`);
    emit(state,{type:'playback/stage',stage:'player-start',embedded:!!state.videoSurface});
    child(state,binaries.mpv,args,cleanEnv(),(message,code)=>{if(message==='أغلق البرنامج المرفق'&&code===0&&state.ready){emit(state,{type:'playback/closed',...state.progress});cleanup(state).then(()=>{if(current===state)current=null;});}else fail(state,message);});
    state.socket=await connectIPC(state,state.ipc);assertSession(state);
    state.trace.record('player-ipc-ready');
    let buffer='';
    state.socket.on('error',()=>fail(state,'انقطعت قناة التحكم بالمشغل'));
    state.socket.on('close',()=>{if(!state.stopped)fail(state,'انقطعت قناة التحكم بالمشغل');});
    const ready=()=>{if(state.ready)return;state.ready=true;state.bootstrapRequest?.destroy();state.stableSince=performance.now();state.firstPosition=state.progress.position??0;state.trace.once('decoder-output',{mode:'render-unmeasured'});state.budget?.ready(playbackState(state));clearTimeout(state.firstFrameWatchdog);state.publishedSeekRevision=state.seekRevision;state.resolveReady(true);emit(state,{type:'playback/ready',...state.progress,embedded:!!state.videoSurface});emitPlaybackState(state);};
    state.socket.on('data',data=>{
      buffer+=data.toString('utf8');if(buffer.length>1024*1024){state.socket.destroy();return;}
      while(buffer.includes('\n')){
        const end=buffer.indexOf('\n'),line=buffer.slice(0,end);buffer=buffer.slice(end+1);let event;try{event=JSON.parse(line);}catch{continue;}
        if(event.request_id!=null){const pending=state.pending.get(event.request_id);if(pending){state.pending.delete(event.request_id);clearTimeout(pending.timer);event.error==='success'?pending.resolve(event.data):pending.reject(new Error('رفض المشغل الأمر'));}}
        if(event.event==='client-message'&&['vantara-fullscreen','vantara-back'].includes(event.args?.[0]))emit(state,{type:'playback/action',action:event.args[0]==='vantara-fullscreen'?'fullscreen':'close'});
        if(event.event==='client-message'&&event.args?.[0]==='vantara-tap')emit(state,{type:'playback/action',action:'tap'});
        if(event.event==='seek'){state.seekRevision=(state.seekRevision??0)+1;state.stableSince=performance.now();}
        if(event.event==='file-loaded')state.trace.once('container-metadata-ready');
        if(event.event==='playback-restart'&&state.ready&&state.seekRevision!==state.publishedSeekRevision) {
          const revision=state.seekRevision;state.publishedSeekRevision=revision;state.seekTarget=null;
          ipcCommand(state,['get_property','time-pos']).then(seconds=>{
            if(Number.isFinite(seconds)&&seconds>=0&&state.seekRevision===revision){state.budget?.seekReady({position:Math.round(seconds*1000),paused:state.mediaPaused});emit(state,{type:'playback/seek',position:Math.round(seconds*1000)});}
          }).catch(()=>{});
        }
        if(event.event==='playback-restart'&&!state.ready) {
          state.restarted=true;
          ipcCommand(state,['get_property','video-out-params']).then(params=>{
            if(state.stopped)return;
            if(Number.isFinite(params?.w)&&params.w>0&&Number.isFinite(params?.h)&&params.h>0){state.progress.videoHeight=params.h;ready();}
            else fail(state,'المصدر لا يوفر إطار فيديو قابلًا للتشغيل؛ قد يكون صوتًا فقط');
          }).catch(()=>{if(!state.stopped)fail(state,'تعذر التحقق من إطار الفيديو في المشغل');});
        }
        if(event.event==='end-file'&&event.reason==='eof') {
          emit(state,{type:'playback/closed',...state.progress});cleanup(state).then(()=>{if(current===state)current=null;});
        }
        if(event.event==='end-file'&&event.reason==='error')fail(state,'تعذر فتح الفيديو في المشغل');
        if(event.event==='property-change'){
          if(event.name==='track-list'&&Array.isArray(event.data)) {
            state.audioTracks=event.data.filter(t=>t.type==='audio'&&Number.isSafeInteger(t.id)&&t.id>=0).slice(0,100)
              .map(t=>({id:t.id,lang:subtitleLanguage(t.lang),label:subtitleLabel(t.title??t.lang??'صوت'),selected:t.selected===true}));
            // أول ما في الملف من قائمة الشخص. الموسوم اختاره mpv عند الفتح (--alang)، وهذا لما لا وسم له
            if(state.audioTracks.length&&!state.audioWhy){
              const pick=chooseAudio(event.data.filter(t=>t.type==='audio'&&Number.isSafeInteger(t.id)).map(t=>({id:t.id,lang:t.lang,name:t.title,isDefault:t.default===true})),state.tune.audio);
              state.audioWhy=pick.why;
              if(!state.audioTracks.some(t=>t.id===pick.id&&t.selected))ipcCommand(state,['set_property','aid',pick.id]).catch(()=>{});
            }
            emit(state,{type:'playback/audio',tracks:state.audioTracks,why:state.audioWhy??null});
            state.subtitleTracks=event.data.filter(t=>t.type==='sub'&&Number.isSafeInteger(t.id)&&t.id>=0).slice(0,200)
              .map(t=>({id:t.id,lang:subtitleLanguage(t.lang)==='und'&&/arab|عرب/i.test(t.title??'')?'ar':subtitleLanguage(t.lang),label:subtitleLabel(t.title??t.lang??'ترجمة'),selected:t.selected===true}));
            const selected=state.subtitleTracks.find(t=>t.selected),selectedId=selected?.id??null;
            const expected=state.subtitleExpectedSelection;
            if(expected&&(expected.none?!selected:selected?.lang===expected.lang&&selected?.label===expected.label))state.subtitleExpectedSelection=null;
            else if(!expected&&state.lastSubtitleSelection!=null&&state.lastSubtitleSelection!==selectedId)state.subtitleManual=true;
            state.lastSubtitleSelection=selectedId;
            // ترجمة عادية (srt/vtt): اتجاه كل سطر من كلامه، فتقف النقطة وعلامة السؤال في آخر العربي، وmpv يبدأ به. ملفات ASS كما ضبطها صانعها
            const shown=event.data.find(t=>t.type==='sub'&&t.selected===true);
            const direction=shown?/^(?:ass|ssa)$/.test(shown.codec??'')?'':'Encoding=-1':null;
            if(direction!=null&&(state.subtitleDirection??'Encoding=-1')!==direction){state.subtitleDirection=direction;ipcCommand(state,['set_property','sub-ass-style-overrides',direction]).catch(()=>{});}
            emitSubtitleTracks(state);autoSubtitle(state);
          }
          // قياس المشغل للوحة «الشبكة» (كالـAPK): الجاهز أمامك، وسرعة ما يصل للمشغل، ومعدل الفيديو. تُرفق بتقدم الوقت التالي.
          // نهاية الحلقة (keep-open): المشغل يبقى على آخر إطار كالـAPK ليعرض «الحلقة التالية» بعدّ تنازلي؛
          // الرجوع للخلف بعد النهاية يعيدها false. الإغلاق صار بيد المستخدم وحده.
          if(event.name==='eof-reached'&&typeof event.data==='boolean'&&state.ready&&state.ended!==event.data){state.ended=event.data;emit(state,{type:'playback/ended',ended:event.data,...state.progress});}
          const metric={'demuxer-cache-duration':'aheadMs','cache-speed':'inputBps','video-bitrate':'videoBps'}[event.name];
          if(metric&&Number.isFinite(event.data)&&event.data>=0)state.progress[metric]=metric==='aheadMs'?Math.round(event.data*1000):Math.round(event.data);
          if(['time-pos','duration'].includes(event.name)&&Number.isFinite(event.data)&&event.data>=0){state.progress[event.name==='time-pos'?'position':'duration']=Math.round(event.data*1000);if(event.name==='time-pos'&&state.ready&&!state.mediaBuffering&&!state.mediaPaused&&!state.advancing&&state.progress.position>state.firstPosition){state.advancing=true;state.trace.once('playback-advancing',{position:state.progress.position});emit(state,{type:'playback/stage',stage:'playback-advancing'});}
            if(event.name==='time-pos'&&state.ready&&!state.mediaBuffering&&!state.mediaPaused){state.stableSince??=performance.now();if(performance.now()-state.stableSince>=3000&&state.progress.position>=state.firstPosition+1000)state.trace.once('stable-playback',{position:state.progress.position});}emit(state,{type:'playback/progress',...state.progress,paused:state.mediaPaused===true,buffering:state.mediaBuffering===true});emitPlaybackState(state);}
          if(event.name==='pause'&&typeof event.data==='boolean'){state.mediaPaused=event.data;state.stableSince=null;if(state.ready)emit(state,{type:'playback/pause',paused:event.data});emitPlaybackState(state);}
          if(event.name==='paused-for-cache'&&typeof event.data==='boolean'){state.mediaBuffering=event.data;state.stableSince=null;emitPlaybackState(state);
            // DeepTrace: قبل أول إطار، mpv متوقف ينتظر بيانات (لا الفك): بداية كل انتظار ونهايته بمدته
            if(!state.ready){if(event.data&&state.cacheWaitAt==null){state.cacheWaitAt=performance.now();state.trace.record('player-cache-wait-start');}
              else if(!event.data&&state.cacheWaitAt!=null){state.trace.record('player-cache-wait-end',{waitMs:performance.now()-state.cacheWaitAt});state.cacheWaitAt=null;}}
            // أول توقف للتخزين بعد بدء العرض: الشبكة أبطأ مما بدأنا به، فالاستئناف ينتظر ثلاث ثوانٍ (لا تقطيع متكرر)
            if(event.data&&state.ready&&!state.rebufferWait){state.rebufferWait=true;void ipcCommand(state,['set_property','cache-pause-wait',REBUFFER_CACHE_WAIT_SECONDS]).catch(()=>{});}}

        }
      }
    });
    await Promise.all(['time-pos','duration','video-out-params','track-list','pause','paused-for-cache','demuxer-cache-duration','cache-speed','video-bitrate','eof-reached'].map((name,i)=>ipcCommand(state,['observe_property',i+1,name])));assertSession(state);
    // جاهزية IPC (المراقبة مسجلة) لا أول إطار: كان اسمها «first-frame» فعرضتها اللوحة «أول صورة» قبل أي فك (عينة المالك
    // 0.4.90: 0.15 ث وأول إطار مفكوك 10.30 ث). أول إطار مفكوك = playback/ready (playback-restart وأبعاد الفيديو)
    state.trace.once('player-ipc-ready');
    emit(state,{type:'playback/stage',stage:'player-ipc-ready'});
    // «اللحظة» وهي بطاقة: لا طبقة أدوات فوقها، فالضغطة على نافذة الفيديو نفسها تصل منها (تُرفع حين تكبر)
    if(state.clip)void ipcCommand(state,['keybind','MBTN_LEFT','script-message vantara-tap']).catch(()=>{});
    const url=state.playUrl=await address;assertSession(state);
    await ipcCommand(state,['loadfile',url]);assertSession(state);
    emit(state,{type:'playback/stage',stage:'player-load'});
    state.resolveCommands(true);
    // تمنع بقاء شاشة سوداء إلى الأبد عندما لا يُنتج المصدر إطارًا.
    // أعد فتح رابط الـproxy الداخلي *مرة واحدة*؛ يحتفظ rqbit بنفس الجلسة
    // والأجزاء التي وصلت، فلا يُعاد حل المغناطيس أو الاختيار أو الإعدادات.
    if(!state.ready) {
      // تورنت ينزل فعلًا (سرعة خلال آخر 15 ث): لا نعيد فتح الفيديو، فإعادة الفتح تهدم ما تجمّع في
      // ذاكرة mpv وتطيل البداية. ننتظر ما دام التنزيل يتحرك (ضمن مهلة البداية الكلية)، ونعيد المحاولة عند التوقف فقط.
      const flowing=()=>state.win&&state.demandFlowAt&&Date.now()-state.demandFlowAt<15000&&Date.now()-state.startedAt<90000;
      const waitWhileFlowing=()=>{
        if(state.stopped||current!==state||state.ready)return;
        if(flowing()){emit(state,{type:'playback/stage',stage:'downloading'});state.firstFrameWatchdog=setTimeout(waitWhileFlowing,10000);return;}
        recover();
      };
      const recover=()=>{
        if(state.stopped||current!==state||state.ready)return;
        emit(state,{type:'playback/retrying',message:'نعيد الاتصال بالفيديو مع إبقاء تنزيل التورنت نشطًا'});
        // Per-file --start survives normal initial loading, but retry explicitly
        // reapplies position and pause so a paused room never starts by itself.
        void ipcCommand(state,['loadfile',url,'replace',-1,`start=${position/1000},pause=${pause?'yes':'no'}`]).catch(()=>{});
        state.firstFrameWatchdog=setTimeout(()=>{
          if(!state.stopped&&current===state&&!state.ready)
            void fail(state,'لم يصل إطار فيديو بعد إعادة المحاولة؛ يمكنك تجربة سيرفر آخر');
        },firstFrameFailureMs);
      };
      state.startedAt??=Date.now();
      state.firstFrameWatchdog=setTimeout(waitWhileFlowing,firstFrameRecoveryMs);
    }
  }
  /**
   * تجهيز مسبق مثل التطبيقات السريعة: ما إن تعرف صفحة العمل أفضل تورنت حتى يبدأ المحرك ويجلب البيانات
   * ويتصل بالشركاء وينزّل أول الملف وآخره (فهرس الحاوية)، ثم يتوقف عن التنزيل. عند الضغط على تشغيل
   * يتبنّى startPlayback نفس الجلسة فيقرأ mpv أول الإطارات من القرص. عدة تجهيزات بأدوار ([PREWARM_ROLES])،
   * وكل واحد يُترك بعد مهلة أو حين يحل محله مثله أو عند بدء التشغيل.
   */
  async function prewarmTorrent({candidate,role='top'}={}) {
    if(closed)return {prewarmed:false};
    candidate=validateCandidate(candidate);
    const spec=PREWARM_ROLES[role];
    if(!candidate.infoHash||!spec)return {prewarmed:false};
    const key=`${candidate.infoHash}|${candidate.fileIdx??''}`;
    const have=prewarms.get(key);
    // نفس التورنت بدور مثله أو أعلى: يبقى كما هو (المرور على «المقترح» لا يعيد تسخينه)
    if(have&&have.state.stopped)prewarms.delete(key);
    else if(have&&have.spec.rank>=spec.rank)return {prewarmed:true};
    // لا ننافس تورنتًا يُشاهَد الآن على عرض النطاق
    // التالية: بعد اكتمال الحالية حتى نهايتها فقط. التورنت نفسه (حزمة موسم) لا يُلمس: إضافته لملف آخر تعيد ضبط أولويات
    // الملف الذي يُشاهَد، ومشاركوه متصلون أصلًا
    if(current&&!current.stopped&&current.win&&(role!=='next'||!current.reachedEnd||current.infoHash===candidate.infoHash))return {prewarmed:false};
    if(have)await dropPrewarm(have.state);
    // كل دور له حد: «مقترح» واحد (الجديد يحل محل القديم)، ومرور واحد، وخلفيان
    const same=[...prewarms.values()].filter(p=>p.role===role);
    if(role==='background'&&same.length>=spec.limit)return {prewarmed:false};
    for(const p of same.slice(0,Math.max(0,same.length-spec.limit+1)))await dropPrewarm(p.state);
    if(closed)return {prewarmed:false};
    const state={session:null,controller:new AbortController(),children:new Set(),pending:new Map(),requestId:0,progress:{},stopped:false,prewarming:true};
    // لا نسخة إعادة تشغيل للتجهيز: الحساب غير معروف بعد، ونسخة الإعادة خاصة بكل حساب
    state.cacheRecorders=new Set();state.torrentReaders=new Map();state.replayStore=null;
    state.rangeSequence=0;state.trace=createStartupTrace(event=>emit(state,event));
    prewarms.set(key,{key,state,role,spec});states.add(state);
    state.prewarmTimer=setTimeout(()=>{if(isPrewarm(state))void dropPrewarm(state);},prewarmTtlMs);
    state.engineTask=(async()=>{
      const startupError=await startup;if(startupError)throw startupError;assertSession(state);
      return engine(state,candidate);
    })();
    state.engineTask.then(()=>prewarmEdges(state,spec),()=>{if(isPrewarm(state))void dropPrewarm(state);});
    return {prewarmed:true};
  }
  /** يقرأ أول الملف وآخره عبر المحرك (فيعطيهما أولوية القارئ) ثم يوقف التنزيل إن لم يُتبنَّ التجهيز بعد. */
  async function prewarmEdges(state,spec=PREWARM_ROLES.top) {
    const w=state.win,size=w?.fileLength;if(!(size>0)||!state.streamUrl)return;
    // الخلفي (tail=0) يبقى صغيرًا: موضع المتابعة لما يُرجَّح تشغيله فقط
    const point=spec.tail?await resumePoints.lookup({infoHash:state.infoHash,fileIdx:w.index}):null;
    const {edges,resume}=prewarmRanges({size,head:spec.head,tail:spec.tail,point});
    const header=({from,to})=>`bytes=${from}-${to}`;
    const read=range=>new Promise(resolve=>{
      const attempt=()=>{
        if(state.stopped||!state.prewarming)return resolve(false);
        const req=http.get(state.streamUrl,{headers:{Range:range,Authorization:`Basic ${Buffer.from(state.auth).toString('base64')}`},signal:state.controller.signal},res=>{
          if(res.statusCode>=500){res.resume();return setTimeout(attempt,250);}
          res.on('data',()=>{});res.once('end',()=>resolve(res.statusCode<300));res.once('error',()=>resolve(false));
        });
        // تُلغى عند تبنّي التشغيل (takePrewarm): قراءة الأطراف الجارية كانت تنافس طلب mpv الأول على المشاركين والسرعة
        (state.edgeRequests??=new Set()).add(req);req.once('close',()=>state.edgeRequests?.delete(req));
        req.on('error',()=>resolve(false));req.setTimeout(90000,()=>req.destroy());
      };
      attempt();
    });
    // الموضع بعد الطرفين لا معهما: المشغّل يقرأ الترويسة والفهرس قبل أن يقفز إليه
    const results=await Promise.all(edges.map(range=>read(header(range))));
    if(resume)results.push(await read(header(resume)));
    state.trace.record('prewarm-edges',{bytes:[...edges,...(resume?[resume]:[])].reduce((sum,{from,to})=>sum+to-from+1,0),complete:results.every(Boolean)});
    if(!state.prewarming||state.stopped||!w)return;
    // التشغيل ينتظر هذا الوعد قبل أن يقرر الاستئناف، فلا يبقى التورنت موقوفًا بعد تبنّيه
    state.prewarmPause=idleTorrent(state.api,state.torrentId,{auth:state.auth,signal:state.controller.signal,body:'',timeout:5000}).then(paused=>{w.paused=paused;},()=>{});
  }
  function takePrewarm(candidate) {
    const key=`${candidate.infoHash}|${candidate.fileIdx??''}`,p=prewarms.get(key);
    if(!p||p.state.stopped)return null;
    prewarms.delete(key);clearTimeout(p.state.prewarmTimer);p.state.prewarming=false;
    // تسخين بدأ قبل الضغط بلحظة (المرور بالفأرة): أطرافه لم تكتمل. التشغيل يطلب ما يحتاجه بنفسه، فلا ينافسه تسخين.
    // عينات المالك (Debug 80): «مُسخَّن قبل الضغط» وأول صورة +14.3 و+18.1 ث، مقابل 0.1–1.25 ث حين اكتمل التسخين قبله
    for(const req of p.state.edgeRequests??[])req.destroy();
    p.state.edgeRequests?.clear();
    return p.state;
  }
  async function dropPrewarm(state) {
    for(const [key,p] of prewarms)if(p.state===state){prewarms.delete(key);clearTimeout(state.prewarmTimer);await cleanup(state);}
  }
  async function dropPrewarms() {
    await Promise.all([...prewarms.values()].map(p=>dropPrewarm(p.state)));
  }
  async function startPlayback({session,candidate,title,position=0,pause=false,ownerId='guest',clipEnd=null,tune=null}={}) {
    if(closed)throw new Error('أغلقت الخدمات');
    if(typeof session!=='string'||!session||session.length>200||!Number.isFinite(position)||position<0||typeof pause!=='boolean')throw new Error('جلسة أو موضع تشغيل غير صالح');
    if(clipEnd!=null&&(!Number.isFinite(clipEnd)||clipEnd<position||clipEnd-position>120000))throw new Error('مدى المقطع غير صالح');
    if(typeof ownerId!=='string'||!/^[A-Za-z0-9_-]{1,200}$/.test(ownerId))throw new Error('هوية حساب غير صالحة');
    candidate=validateCandidate(candidate);
    const adopted=takePrewarm(candidate);
    // ما بقي من التسخين ينافس التشغيل على المشاركين والسرعة: يُترك (المحرك الدائم يبقيه دافئًا 60 ث)
    void dropPrewarms();
    const old=current,state=adopted??{session,controller:new AbortController(),children:new Set(),pending:new Map(),requestId:0,progress:{},stopped:false};
    state.session=session;state.tune=readTune(tune);state.audioWhy=null;state.subtitleGraceOver=false;
    // «اللحظة»: المدى وحده ينزل (لا نصف جيجا أمامه)، ويقف mpv عند آخره. يُرفع الحدّان حين تكبر إلى المشغّل (أمر moment)
    state.clip=clipEnd!=null?{end:clipEnd,cacheSeconds:Math.ceil((clipEnd-position)/1000)+4}:null;
    state.subtitleTracks=[];state.subtitleFiles=new Map();state.subtitleJobs=new Map();state.subtitleQueue=Promise.resolve();state.subtitleCatalog=new Map();state.subtitleSequence=0;state.subtitleAutoTried=new Set();state.subtitleAuto=null;
    if(!adopted){state.cacheRecorders=new Set();state.torrentReaders=new Map();state.replayStore=candidate.infoHash?replayFor(ownerId):null;}
    state.whenReady=new Promise(resolve=>state.resolveReady=resolve);
    state.whenCommands=new Promise(resolve=>state.resolveCommands=resolve);
    current=state;states.add(state);
    if(adopted)state.trace.record('source-selected',{fileIdx:candidate.fileIdx,mode:'prewarmed'});
    else{state.rangeSequence=0;state.trace=createStartupTrace(event=>emit(state,event));state.trace.record('source-selected',{fileIdx:candidate.fileIdx,mode:'cold'});}
    state.budget=createPlaybackBudget({torrent:!!candidate.infoHash,onTimeout:reason=>{
      if(state.stopped||current!==state)return;
      emit(state,{type:'playback/recovery-needed',reason});
      void fail(state,reason==='startup'?'انتهت مهلة بدء المصدر؛ اختر سيرفرًا آخر':reason==='seek'?'لم يصل المقطع المطلوب؛ أعد المحاولة أو اختر سيرفرًا آخر':'توقف تقدم الفيديو؛ اختر سيرفرًا آخر');
    }});
    try{
      const startupError=await startup;if(startupError)throw startupError;assertSession(state);
      if(old){publish({type:'playback/closed',session:old.session,replaced:true,...old.progress});await cleanup(old);}assertSession(state);
      emit(state,{type:'playback/preparing',title:String(title??'VANTARA').replace(/[\x00-\x1f\x7f]/g,' ').slice(0,300)});
      // لوحة المشغّل تفتح مع preparing: ما سُجّل قبله (التسخين كله، واختيار المصدر) كان يضيع فيظهر «البدء: غير معروف»
      for(const event of state.trace?.snapshot()??[])emit(state,event);
      const address=(async()=>{
      let url;
      if(adopted){
        // التورنت جُهّز في الخلفية من صفحة العمل: المحرك والبيانات وأول الملف وفهرسه على القرص.
        if(state.replayEntry)void state.engineTask.catch(error=>{if(!state.stopped)void fail(state,error.message);});
        else await state.engineTask;
        assertSession(state);
        await state.prewarmPause;
        if(state.win?.paused){await localJSON(state.api,`/torrents/${state.torrentId}/start`,{auth:state.auth,signal:state.controller.signal,body:'',timeout:5000});state.win.paused=false;}
        assertSession(state);url=await makeProxy(state,null,{},true);
      }else if(candidate.infoHash){
        state.replayEntry=await state.replayStore?.lookup({infoHash:candidate.infoHash,...(candidate.fileIdx!=null?{fileIdx:candidate.fileIdx}:{}),...(candidate.fileIdx==null&&candidate.filename?{filename:basename(String(candidate.filename).replaceAll('\\','/'))}:{})});
        state.trace.record('replay-lookup',{mode:state.replayEntry?'replay-descriptor':'cold'});
        assertSession(state);
        state.engineTask=engine(state,candidate);
        // The independent verified replay copy can supply container headers and
        // first frames while normal, fully checked rqbit discovery runs behind it.
        if(state.replayEntry)void state.engineTask.catch(error=>{if(!state.stopped)void fail(state,error.message);});
        else await state.engineTask;
        assertSession(state);url=await makeProxy(state,null,{},true);
      }else url=await makeProxy(state,candidate.url,candidate.headers);
      assertSession(state);return url;
      })();
      address.catch(()=>{}); // فشله يُقال من المشغّل الذي ينتظره، لا رفضًا بلا صاحب
      await player(state,address,title,position,pause);assertSession(state);
      clearTimeout(state.subtitleGrace);state.subtitleGrace=setTimeout(()=>{state.subtitleGraceOver=true;autoSubtitle(state);},SUBTITLE_GRACE_MS);state.subtitleGrace.unref?.();
      const embedded=(Array.isArray(candidate.subtitles)?candidate.subtitles:[]).slice(0,100).sort((a,b)=>Number(subtitleLanguage(b?.lang)==='ar')-Number(subtitleLanguage(a?.lang)==='ar'));
      for(const subtitle of embedded)void loadSubtitle(state,subtitle).catch(()=>{});
      return {started:true};
    }catch(e){const wasCancelled=state.stopped||current!==state||closed;if(!wasCancelled)emit(state,{type:'playback/error',message:e.message?.match(/ملف|fileIdx|هوية|DASH|تورنت|المصدر|المساحة|مساحة|كاش|حجم/)?e.message:'تعذر بدء تشغيل الفيديو'});await cleanup(state);if(current===state)current=null;if(state.failure)throw new Error(state.failure);if(wasCancelled)throw cancelled();throw new Error(e.message?.match(/ملف|fileIdx|هوية|DASH|تورنت|المصدر|المساحة|مساحة|كاش|حجم/)?e.message:'تعذر بدء تشغيل الفيديو');}
  }
  async function stopPlayback({session}={}) {
    const state=current;if(!state||state.session!==session)return;
    publish({type:'playback/closed',session:state.session,...state.progress});await cleanup(state);if(current===state)current=null;
  }
  async function downloadSubtitle(state,value) {
    const controller=new AbortController(),abort=()=>controller.abort();
    const download=state.subtitleDownload={url:value.url,controller,superseded:false};
    state.controller.signal.addEventListener('abort',abort,{once:true});
    const timer=setTimeout(abort,15000);let response;
    try {
      let url=value.url;
      for(let redirects=0;;redirects++) {
        response=await secureResponse(url,{headers:{Accept:'text/plain,application/x-subrip,text/vtt,text/x-ssa'},signal:controller.signal,timeout:15000,lookup});
        if(response.statusCode<300||response.statusCode>=400)break;
        if(redirects>=4||typeof response.headers.location!=='string')throw new Error('توجيه الترجمة تجاوز الحد أو أعاد رابطًا غير صالح');
        try { url=publicURL(new URL(response.headers.location,url).href).href; }
        catch { throw new Error('توجيه الترجمة إلى عنوان غير مسموح'); }
        response.destroy();
      }
      if(response.statusCode<200||response.statusCode>=300)throw new Error('تعذر تنزيل الترجمة؛ استجابة غير ناجحة');
      const validated=validateSubtitleText(await readResponse(response,2*1024*1024,data=>{
        const bom=data[0]===0xef&&data[1]===0xbb&&data[2]===0xbf?'utf-8':data[0]===0xff&&data[1]===0xfe?'utf-16le':data[0]===0xfe&&data[1]===0xff?'utf-16be':null;
        const declared=/charset\s*=\s*["']?([^;\s"']+)/i.exec(response.headers['content-type']??'')?.[1];
        if(bom||declared){try{return new TextDecoder(bom||declared).decode(data);}catch{throw new Error('ترميز ملف الترجمة غير مدعوم');}}
        if(value.lang==='ar'){try{return new TextDecoder('utf-8',{fatal:true}).decode(data);}catch{return new TextDecoder('windows-1256').decode(data);}}
        return data.toString('utf8');
      }));assertSession(state);
      const storage=await fs.statfs(userData,{bigint:true});assertSession(state);
      if(storage.bavail*storage.bsize<BigInt(Buffer.byteLength(validated.text))+8n*1024n**2n)throw new Error('المساحة لا تكفي لتنزيل الترجمة؛ حرر 8 ميغابايت على الأقل');
      if(!state.subtitleDir){state.subtitleDir=join(userData,'subtitle-cache',secret());await mkdir(state.subtitleDir,{recursive:true});assertSession(state);}
      const path=join(state.subtitleDir,`${secret()}.${validated.extension}`);
      await fs.writeFile(path,validated.text,{encoding:'utf8',flag:'wx',mode:0o600});assertSession(state);
      return path;
    } catch(error){
      if(download.superseded)throw Object.assign(new Error('اختيار ترجمة قديم'),{code:'SUBTITLE_SUPERSEDED'});
      throw error;
    } finally { if(state.subtitleDownload?.controller===controller)state.subtitleDownload=null;clearTimeout(timer);state.controller.signal.removeEventListener('abort',abort);response?.destroy(); }
  }
  function emitSubtitleTracks(state,message) {
    const pending=[...state.subtitleCatalog.values()].filter(track=>!state.subtitleFiles.has(track.url)).map(({id,lang,label})=>({id,lang,label,selected:false,origin:'addon'}));
    emit(state,{type:'playback/subtitles',tracks:[...state.subtitleTracks,...pending],...(message?{message}:{})});
  }
  function registerSubtitle(state,value) {
    if(!plain(value)||typeof value.url!=='string')throw new Error('طلب ترجمة غير صالح');
    const url=publicURL(value.url).href;
    if(!state.subtitleCatalog.has(url)){
      if(state.subtitleCatalog.size>=500)throw new Error('عدد نتائج الترجمة أكبر من الحد');
      state.subtitleCatalog.set(url,{id:--state.subtitleSequence,url,lang:subtitleLanguage(value.lang),label:subtitleLabel(value.label??value.lang??'ترجمة')});
      emitSubtitleTracks(state);autoSubtitle(state);
    }
  }
  // الترجمة بلغات الشخص وترتيبها: من الفيديو نفسه، ثم من الإضافات. ما لم يختر بنفسه، فأول لغة في قائمته تجهز تظهر،
  // وتحل محلها لغة أعلى متى وصلت. ملف الإضافة الفاشل يُتجاوز بصمت (3 محاولات).
  const wantedSubtitles=state=>{const a=state.audioTracks?.find(t=>t.selected);return autoSubtitles(a?{lang:a.lang,name:a.label}:null,state.tune.subs);};
  const subtitleRank=(wanted,t)=>{const i=wanted.findIndex(w=>speaks({lang:t.lang,name:t.label},w));return i<0?Infinity:i;};
  function autoSubtitle(state) {
    if(state.stopped||current!==state||state.subtitleManual||state.subtitleAuto||state.subtitleExpectedSelection)return;
    const wanted=wantedSubtitles(state),shown=state.subtitleTracks.find(t=>t.selected);
    if(!wanted.length){if(shown){state.subtitleExpectedSelection={none:true};void ipcCommand(state,['set_property','sid','no']).catch(()=>{state.subtitleExpectedSelection=null;});}return;}
    const now=shown?subtitleRank(wanted,shown):Infinity;
    for(let rank=0;rank<wanted.length&&rank<now;rank++){
      const here=state.subtitleTracks.find(t=>subtitleRank(wanted,t)===rank);
      if(here){state.subtitleExpectedSelection={lang:here.lang,label:here.label};void ipcCommand(state,['set_property','sid',here.id]).catch(()=>{state.subtitleExpectedSelection=null;});return;}
      // لغة ليست الأولى لا تُنزَّل قبل أن تأخذ الأولى وقتها: لا ترجمة إنجليزية تظهر ثم تبدلها العربية
      if(rank>0&&!state.subtitleGraceOver)return;
      const next=[...state.subtitleCatalog.values()].find(t=>subtitleRank(wanted,t)===rank&&!state.subtitleFiles.has(t.url)&&!state.subtitleAutoTried.has(t.url));
      if(!next)continue;
      if(state.subtitleAutoTried.size>=3)return;
      state.subtitleAutoTried.add(next.url);
      state.subtitleAuto=loadSubtitle(state,{url:next.url,lang:next.lang,label:next.label},{quiet:true}).catch(()=>{})
        .finally(()=>{state.subtitleAuto=null;autoSubtitle(state);});
      return;
    }
  }
  function chooseSubtitle(state,url) {
    state.subtitleManual=true;state.subtitleWanted=url;
    if(state.subtitleDownload&&state.subtitleDownload.url!==url){state.subtitleDownload.superseded=true;state.subtitleDownload.controller.abort();}
  }
  function loadSubtitle(state,value,{quiet=false}={}) {
    assertSession(state);
    if(!plain(value)||typeof value.url!=='string'||value.select!=null&&typeof value.select!=='boolean')return Promise.reject(new Error('طلب ترجمة غير صالح'));
    let url;try{url=publicURL(value.url).href;}catch{return Promise.reject(new Error('رابط ترجمة غير مسموح'));}
    if(value.select===true)chooseSubtitle(state,url);
    const existing=state.subtitleFiles.get(url);
    if(existing)return value.select===true?ipcCommand(state,['set_property','sid',existing.id]):Promise.resolve();
    if(state.subtitleJobs.has(url)){
      const pending=state.subtitleJobs.get(url);
      if(state.subtitleDownload?.url===url&&state.subtitleDownload.superseded)return pending.catch(()=>{}).then(()=>{assertSession(state);if(state.subtitleWanted===url)return loadSubtitle(state,value);});
      return pending;
    }
    const subtitle={url,lang:subtitleLanguage(value.lang),label:subtitleLabel(value.label??value.lang??'ترجمة'),select:value.select};
    const job=state.subtitleQueue.then(async()=>{
      assertSession(state);
      if(state.subtitleManual&&state.subtitleWanted!==url)return;
      const loaded=[...state.subtitleFiles.values()];
      const atLimit=loaded.length>=8||subtitle.lang!=='ar'&&loaded.filter(s=>s.lang!=='ar').length>=4;
      if(atLimit&&subtitle.select!==true)throw new Error('وصلت الترجمات إلى الحد؛ يمكن تحميل 8 مسارات منها 4 بغير العربية');
      const path=await downloadSubtitle(state,subtitle);
      try {
        if(!await state.whenReady)throw cancelled();assertSession(state);
        if(state.subtitleManual&&state.subtitleWanted!==url){await rm(path,{force:true});return;}
        if(atLimit){
          const old=loaded.find(file=>Number.isSafeInteger(file.id)&&!state.subtitleTracks.some(track=>track.id===file.id&&track.selected)&&(subtitle.lang==='ar'||file.lang!=='ar'));
          if(!old)throw new Error('تعذر تحرير مسار ترجمة قديم؛ أعد الاختيار');
          await ipcCommand(state,['sub-remove',old.id]);state.subtitleFiles.delete(old.url);await rm(old.path,{force:true});
        }
        const selected=state.subtitleTracks.find(t=>t.selected);
        // بلا قائمة لغات تنطبق عليه يظهر حين لا شيء غيره، وإلا فبرتبته في قائمة الشخص
        const wanted=wantedSubtitles(state),automatic=!state.subtitleManual&&wanted.length>0&&(!selected?state.tune.given!==true||subtitleRank(wanted,subtitle)<Infinity:subtitleRank(wanted,subtitle)<subtitleRank(wanted,selected));
        const select=state.subtitleManual?state.subtitleWanted===url:subtitle.select===true||subtitle.select!==false&&automatic;
        if(select)state.subtitleExpectedSelection={lang:subtitle.lang,label:subtitle.label};
        await ipcCommand(state,['sub-add',path,select?'select':'auto',subtitle.label,subtitle.lang]);assertSession(state);
        const all=await ipcCommand(state,['get_property','track-list']);assertSession(state);
        const track=Array.isArray(all)?all.filter(t=>t.type==='sub'&&(t['external-filename']===path||t.title===subtitle.label&&subtitleLanguage(t.lang)===subtitle.lang)).at(-1):null;
        if(!Number.isSafeInteger(track?.id))throw new Error('لم يسجل المشغل مسار الترجمة');
        state.subtitleFiles.set(url,{...subtitle,path,id:track.id});emitSubtitleTracks(state);
        if(subtitle.select===true)state.subtitleManual=true;
      } catch(error){state.subtitleExpectedSelection=null;await rm(path,{force:true}).catch(()=>{});throw error;}
    }).catch(error=>{
      if(!quiet&&error.code!=='SUBTITLE_SUPERSEDED'&&!state.stopped&&current===state&&(!state.subtitleManual||state.subtitleWanted===url))emitSubtitleTracks(state,error.message?.match(/ترجمة|ترجمات|المساحة|الحد/)?error.message:'تعذر تحميل الترجمة؛ يستمر الفيديو');
      throw error;
    }).finally(()=>{if(state.subtitleJobs.get(url)===job)state.subtitleJobs.delete(url);});
    state.subtitleJobs.set(url,job);state.subtitleQueue=job.catch(()=>{});
    return job;
  }
  async function playbackCommand({session,command,value}={}) {
    const state=current;if(!state||state.session!==session||state.stopped)throw new Error('جلسة تشغيل قديمة');
    if(!await state.whenCommands)throw cancelled();
    assertSession(state);
    if(command==='pause'&&typeof value==='boolean')await ipcCommand(state,['set_property','pause',value]);
    else if(command==='seek'&&Number.isFinite(value)&&value>=0){state.seekTarget=value;state.budget?.seek(value);await ipcCommand(state,['seek',value/1000,'absolute']);}
    else if(command==='rate'&&Number.isFinite(value)&&value>=0.95&&value<=1.05)await ipcCommand(state,['set_property','speed',value]);
    else if(command==='speed'&&Number.isFinite(value)&&value>=0.25&&value<=3)await ipcCommand(state,['set_property','speed',value]);
    else if(command==='video-fit'&&['fit','fill'].includes(value))await ipcCommand(state,['set_property','panscan',value==='fill'?1:0]);
    // «اللحظة»: نهاية المقطع (null = الحلقة كاملة)، و`full` يعيد مخزن المشاهدة كاملًا بلا إعادة تحميل
    else if(command==='moment'&&plain(value)&&(value.end===null||Number.isFinite(value.end)&&value.end>0)) {
      await ipcCommand(state,['set_property','end',value.end===null?'none':String(value.end/1000)]);
      if(value.full===true){state.clip=null;void ipcCommand(state,['keybind','MBTN_LEFT','ignore']).catch(()=>{});await ipcCommand(state,['set_property','demuxer-max-bytes',state.fullCache?.bytes??'256MiB']);await ipcCommand(state,['set_property','cache-secs',3600]);}
    }
    // استوديو اللحظة: المقطع المختار يدور داخل mpv نفسه (null = لا دوران)
    else if(command==='loop'&&(value===null||plain(value)&&Number.isFinite(value.start)&&Number.isFinite(value.end)&&value.start>=0&&value.end>value.start)){
      await ipcCommand(state,['set_property','ab-loop-a',value?value.start/1000:'no']);
      await ipcCommand(state,['set_property','ab-loop-b',value?value.end/1000:'no']);
    }
    // الفيديو يصغر إلى إطاره داخل نافذته نفسها (استوديو اللحظة)، فتبقى أدوات المشغّل فوقه وحوله
    else if(command==='video-frame'&&plain(value)&&['left','right','top','bottom'].every(k=>Number.isFinite(value[k])&&value[k]>=0&&value[k]<=.9)&&value.left+value.right<=.95&&value.top+value.bottom<=.95)
      await Promise.all(['left','right','top','bottom'].map(k=>ipcCommand(state,['set_property',`video-margin-ratio-${k}`,value[k]])));
    else if(command==='subtitle-position'&&Number.isFinite(value)&&value>=0&&value<=100)await ipcCommand(state,['set_property','sub-pos',value]);
    else if(command==='subtitle-background'&&['shadow','box'].includes(value)){
      // «ظل» = حدود وظل (افتراضي mpv)، «خلفية داكنة» = صندوق نصف شفاف خلف السطر كما في الجوال
      await ipcCommand(state,['set_property','sub-border-style',value==='box'?'opaque-box':'outline-and-shadow']);
      await ipcCommand(state,['set_property','sub-back-color',value==='box'?'#B3000000':'#00000000']);
    }
    else if(command==='volume'&&Number.isFinite(value)&&value>=0&&value<=100)await ipcCommand(state,['set_property','volume',value]);
    else if(command==='audio-select'&&Number.isSafeInteger(value)&&state.audioTracks?.some(t=>t.id===value))await ipcCommand(state,['set_property','aid',value]);
    else if(command==='subtitle-load')await loadSubtitle(state,value);
    else if(command==='subtitle-register')registerSubtitle(state,value);
    else if(command==='subtitle-off') {chooseSubtitle(state,null);await ipcCommand(state,['set_property','sid','no']);}
    else if(command==='subtitle-select'&&Number.isSafeInteger(value)&&value<0&&[...state.subtitleCatalog.values()].some(t=>t.id===value))await loadSubtitle(state,{...[...state.subtitleCatalog.values()].find(t=>t.id===value),select:true});
    else if(command==='subtitle-select'&&Number.isSafeInteger(value)&&state.subtitleTracks.some(t=>t.id===value)) {chooseSubtitle(state,null);await ipcCommand(state,['set_property','sid',value]);}
    else if(command==='subtitle-delay'&&Number.isFinite(value)&&Math.abs(value)<=60000)await ipcCommand(state,['set_property','sub-delay',value/1000]);
    // شكل الترجمة كما اختاره الشخص. خاصية لا يعرفها إصدار mpv أقدم تُتجاوز، والبقية تعمل
    else if(command==='subtitle-style'){// ما تغيّر وحده: إعادة ضبط خاصية تعيد بناء المسار تُخفي السطر الظاهر والفيديو متوقف
      const last=state.subtitleStyle??=new Map();for(const [name,option]of subtitleStyle(value))if(last.get(name)!==option){last.set(name,option);await ipcCommand(state,['set_property',name,option]).catch(()=>{});}}
    else if(command==='subtitle-size'&&Number.isFinite(value)&&value>=20&&value<=80)await ipcCommand(state,['set_property','sub-font-size',value]);
    else throw new Error('أمر مشغل غير مسموح');
  }
  // Explicit native-embedding smoke hook: not registered on the renderer IPC bridge.
  // It verifies mpv's real input.conf mapping and client-message dispatch, NOT
  // whether a CI runner can focus a separate Win32 child with physical hardware.
  async function smokeMpvBinding({session,key}={}) {
    const state=current;
    if(!videoHost||!inputConf||!state||state.stopped||state.session!==session)throw new Error('Embedded MPV smoke session unavailable');
    if(key!=='F11'&&key!=='ESC')throw new Error('MPV smoke key is not allowed');
    if(!await state.whenCommands)throw cancelled();
    // IPC keypress is not a reliable substitute for physical Win32 HWND focus
    // on CI. Prove mpv loaded the actual mapping, then exercise the very same
    // script-message through its real IPC client-message dispatcher.
    const eventName=key==='F11'?'vantara-fullscreen':'vantara-back';
    const bindings=await ipcCommand(state,['get_property','input-bindings']);
    if(!Array.isArray(bindings)||!bindings.some(b=>String(b.key??'').toUpperCase()===key&&String(b.cmd??'').includes('script-message '+eventName)))
      throw new Error('MPV did not load the expected native key binding');
    return ipcCommand(state,['script-message',eventName]);
  }
  // Internal verification only: not registered on the renderer IPC bridge.
  /**
   * صورة مصغرة لشريط التقدم (طلب المالك، كـCloudStream): إطار واحد مصغّر (320px) من نفس رابط الحلقة عبر mpv ثانٍ خفيف
   * بلا صوت ولا نافذة، مرة لكل 10 ث ومحفوظ للجلسة. التورنت: فقط حيث القطع نازلة أصلًا، فلا يطلب المحرك قطعًا جديدة
   * تزاحم المشاهدة. طلب واحد في كل لحظة والأحدث يفوز.
   */
  /** الإطار الظاهر الآن صورةً («اللحظة»: الصورة الثابتة على البطاقة، وغلاف الانتقال). من mpv نفسه: لا قفزة ولا نافذة ثانية. */
  async function momentStill({session}={}){
    const s=current;
    if(!s||s.session!==session||s.stopped||!s.ready)return {available:false};
    const dir=await fs.mkdtemp(join(tmpdir(),'vantara-still-'));
    try{
      const file=join(dir,'still.jpg');
      await ipcCommand(s,['set_property','screenshot-jpeg-quality',78]);
      await ipcCommand(s,['screenshot-to-file',file,'video']);
      return {available:true,positionMs:s.progress.position??0,src:`data:image/jpeg;base64,${(await fs.readFile(file)).toString('base64')}`};
    }catch{return {available:false};}
    finally{await rm(dir,{recursive:true,force:true}).catch(()=>{});}
  }
  /** `stepMs`: دقة الموضع. شريط التقدم كل 10 ث، وشريط «اللحظة» كل ثانية أو ثانيتين. */
  async function previewFrame({session,positionMs,stepMs=10000}={}){
    const step=Number.isFinite(stepMs)?Math.max(1000,Math.min(10000,Math.round(stepMs))):10000;
    const s=current;
    if(!s||s.session!==session||s.stopped||!s.ready||!s.playUrl)return {available:false};
    const duration=Number(s.progress.duration)||0;
    const ms=Math.max(0,Math.round(Number(positionMs)/step)*step);
    if(!Number.isFinite(ms))return {available:false};
    const seekMs=duration>0 ? Math.min(ms,Math.max(0,duration-1000)) : ms;
    if(s.thumbs.has(ms))return {available:true,positionMs:ms,src:s.thumbs.get(ms)};
    if(s.torrentId&&s.win&&duration>0){
      try{
        const {bits}=await localBitfield(s.api,`/torrents/${s.torrentId}/haves`,{auth:s.auth,signal:s.controller.signal,timeout:2000});
        const start=s.win.fileOffset+Math.floor(seekMs/duration*s.win.fileLength),len=s.win.pieceLength||1;
        const end=Math.min(start+2*1024*1024,s.win.fileOffset+s.win.fileLength-1);
        for(let p=Math.floor(start/len);p<=Math.floor(end/len);p++)if(!hasPiece(bits,p))return {available:false,positionMs:ms,reason:'not-downloaded'};
      }catch{return {available:false};}
    }
    const seq=s.thumbSeq=(s.thumbSeq??0)+1;
    try{await s.thumbBusy;}catch{}
    if(seq!==s.thumbSeq||s.stopped||current!==s)return {available:false,stale:true};
    const keep=src=>{if(s.thumbs.size>=120)s.thumbs.delete(s.thumbs.keys().next().value);s.thumbs.set(ms,src);return src;};
    // مشغّل معاينة واحد يبقى مفتوحًا (preview-process.mjs)؛ ورابط لا يفتحه يُعاد بالطريقة القديمة
    if(!s.stopped){
      s.preview??=createPreviewProcess({binary:binaries.mpv,url:s.playUrl,env:cleanEnv(),platform});
      if(s.preview.usable){
        const src=await s.preview.frame(seekMs/1000);
        if(s.stopped||current!==s)return {available:false,stale:true};
        if(src)return {available:true,positionMs:ms,src:keep(src)};
        if(seq!==s.thumbSeq)return {available:false,stale:true};
        if(s.preview.usable)return {available:false,positionMs:ms};
      }
    }
    const job=(async()=>{
      const dir=await fs.mkdtemp(join(tmpdir(),'vantara-thumb-'));
      try{
        const args=['--no-config','--terminal=no','--really-quiet','--no-audio','--no-sub','--vo=image','--vo-image-format=jpg','--vo-image-jpeg-quality=72',`--vo-image-outdir=${dir}`,'--frames=1',`--start=${(seekMs/1000).toFixed(1)}`,'--hr-seek=no','--vf=scale=320:-2','--untimed',s.playUrl];
        await new Promise(resolveDone=>{
          const p=spawn(binaries.mpv,args,{env:cleanEnv(),stdio:'ignore',windowsHide:true,shell:false});
          const kill=setTimeout(()=>{try{p.kill();}catch{}},6000);
          p.once('exit',()=>{clearTimeout(kill);resolveDone();});p.once('error',()=>{clearTimeout(kill);resolveDone();});
        });
        const file=(await fs.readdir(dir)).find(n=>/\.jpe?g$/i.test(n));
        if(!file)return null;
        const src=`data:image/jpeg;base64,${(await fs.readFile(join(dir,file))).toString('base64')}`;
        return keep(src);
      }finally{await rm(dir,{recursive:true,force:true}).catch(()=>{});}
    })();
    s.thumbBusy=job;
    const src=await job.catch(()=>null);
    return src?{available:true,positionMs:ms,src}:{available:false,positionMs:ms};
  }
  async function inspectPlayback({session}={}){const s=current;if(!s||s.session!==session||s.stopped)throw new Error('جلسة تشغيل قديمة');const [video,subtitleDelay]=await Promise.all([ipcCommand(s,['get_property','video-out-params']),ipcCommand(s,['get_property','sub-delay'])]);return {video,subtitleDelay,diagnostics:s.trace.snapshot(),frameEvidence:{decoded:s.ready===true,rendered:'unmeasured'}};}
  async function close(){closed=true;await dropPrewarms();for(const c of resourceControllers)c.abort();await startup;await Promise.all([...states].map(cleanup));const last=hub;hub=null;await stopHub(last);if(last?.cacheParent)await rm(last.cacheParent,{recursive:true,force:true}).catch(()=>{});await Promise.all([...replayCaches.values()].map(cache=>cache.close()));puncher.close?.();current=null;}
  /** مضيف اجتاز صفحة التحقق الظاهرة: طلباته من جلسة المتصفح (فيها كوكي التحقق) كما بعد الحل المخفي. */
  function trustBrowserHost(host){
    const name=String(host??'').toLowerCase();
    if(browserFetch&&/^[a-z0-9.-]+\.[a-z]{2,}$/.test(name))browserHosts.set(name,Date.now()+BROWSER_HOST_MS);
  }
  return {requestResource,prewarmTorrent,warmTorrent,startPlayback,stopPlayback,playbackCommand,inspectPlayback,previewFrame,momentStill,smokeMpvBinding,trustBrowserHost,close};
}

export function validateTorrentStorage(file,availableBytes) {
  return validateStreamingHeadroom(file,availableBytes);
}

function subtitleLanguage(value) {
  const text=typeof value==='string'?value.slice(0,40):'und';
  return /^(ar|ara|arabic)(?:-|$)/i.test(text)?'ar':/^(en|eng|english)(?:-|$)/i.test(text)?'en':/^[a-z]{2,3}(?:-[a-z0-9]{1,8})*$/i.test(text)?text:'und';
}
function subtitleLabel(value) {return String(value).replace(/[\x00-\x1f\x7f]/g,' ').slice(0,200);}
export function validateSubtitleText(text) {
  if(typeof text!=='string'||Buffer.byteLength(text)>2*1024*1024)throw new Error('ملف الترجمة أكبر من الحد 2 ميغابايت');
  text=text.replace(/^\uFEFF/,'');
  if(/[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(text)||/^(?:\s*<(?:!doctype|html|\?xml)|#EXTM3U|PK\x03\x04)/i.test(text)||text.includes('\uFFFD'))throw new Error('ملف الترجمة ليس نصًا UTF-8 صالحًا');
  const cues=text.match(/^\s*(?:\d{2}:)?\d{2}:\d{2}[.,]\d{3}\s*-->\s*(?:\d{2}:)?\d{2}:\d{2}[.,]\d{3}/gm)??[];
  if(cues.length>20000)throw new Error('عدد أسطر الترجمة أكبر من الحد');
  if(cues.length)return {text,extension:/^WEBVTT(?:\s|$)/.test(text)?'vtt':'srt'};
  if(/^\[Script Info\]/mi.test(text)&&/^\[Events\]/mi.test(text)&&/^Dialogue:/mi.test(text))return {text,extension:'ass'};
  throw new Error('لا توجد ترجمة SRT/VTT/ASS صالحة في الاستجابة');
}
