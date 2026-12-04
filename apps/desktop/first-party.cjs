const ORIGIN='https://vantara-sync.ngm-309.workers.dev';
// خادم بديل ضبطه المستخدم (الإعدادات ← عناوين الخادم؛ خطة «Cloudflare طبقة اختيارية» العمود 4): HTTPS فقط، أو
// 127.0.0.1/localhost لتجربة خادم محلي. لا عنوان آخر يُقبل، فالنقل لا يصير وكيلًا عامًا.
function serverOrigin(value){
  try{
    const u=new URL(String(value??''));
    const local=u.protocol==='http:'&&['127.0.0.1','localhost'].includes(u.hostname);
    if((u.protocol!=='https:'&&!local)||u.username||u.password)return null;
    return u.origin;
  }catch{return null;}
}
exports.ORIGIN=ORIGIN;
exports.serverOrigin=serverOrigin;
exports.firstPartyRequest=async function({url,method='GET',headers={},body=null,bodyBase64=null}={},fetchImpl,origins=[ORIGIN]){
  const target=new URL(url);
  if(!origins.includes(target.origin)||target.username||target.password||(!target.pathname.startsWith('/v1/')&&target.pathname!=='/health')||!['GET','POST','PATCH','PUT','DELETE'].includes(method))throw new Error('طلب الحساب ليس إلى خادم فانتارا');
  if(body!=null&&(typeof body!=='string'||Buffer.byteLength(body)>4*1024*1024)||method==='GET'&&body!=null)throw new Error('بيانات حساب غير صالحة');
  if(bodyBase64!=null){
    if(body!=null||method==='GET'||typeof bodyBase64!=='string'||bodyBase64.length>6*1024*1024||!/^[A-Za-z0-9+/]*={0,2}$/.test(bodyBase64))throw new Error('بيانات صورة الحساب غير صالحة');
    body=Buffer.from(bodyBase64,'base64');if(body.length>4*1024*1024)throw new Error('صورة الحساب أكبر من الحد');
  }
  const allowedHeaders=new Set(['authorization','content-type','accept','if-none-match','x-vantara-device-id','x-vantara-version','x-vantara-channel','x-vantara-platform','x-vantara-bootstrap-secret','x-vantara-server-member','x-vantara-request-secret']);
  const checked={};
  for(const [key,value]of Object.entries(headers)){
    if(!allowedHeaders.has(key.toLowerCase())||typeof value!=='string'||value.length>16000||/[\x00-\x1f\x7f]/.test(value))throw new Error('رؤوس حساب غير صالحة');
    checked[key.toLowerCase()]=value;
  }
  const response=await fetchImpl(target.href,{method,headers:checked,...(body!=null?{body}:{}),credentials:'omit',redirect:'error',signal:AbortSignal.timeout(30000)});
  const chunks=[];let size=0;
  for await(const chunk of response.body??[]){size+=chunk.byteLength;if(size>8*1024*1024)throw new Error('استجابة الحساب أكبر من الحد');chunks.push(Buffer.from(chunk));}
  return{status:response.status,text:Buffer.concat(chunks).toString('utf8'),headers:{'content-type':response.headers.get('content-type')??'application/json'}};
};

/**
 * جسر Cloudflare REST API على ويندوز: محصور حصريًا بـ https://api.cloudflare.com/client/v4/...
 */
exports.cloudflareApiRequest=async function({path:rawPath='',method='GET',token='',body=null,contentType='application/json',multipart=null}={},fetchImpl){
  const m=String(method||'GET').toUpperCase();
  if(!['GET','POST','PUT','PATCH','DELETE'].includes(m))throw new Error('طريقة غير صالحة');
  const cleanToken=String(token||'').trim();
  if(!cleanToken||cleanToken.length>512||/[\x00-\x20\x7f]/.test(cleanToken))throw new Error('توكن Cloudflare غير صالح');
  const normPath=String(rawPath||'').startsWith('/')?String(rawPath):`/${String(rawPath||'')}`;
  const target=new URL(`https://api.cloudflare.com/client/v4${normPath}`);
  if(target.protocol!=='https:'||target.hostname!=='api.cloudflare.com'||!target.pathname.startsWith('/client/v4/')||target.username||target.password||target.pathname.includes('..'))throw new Error('مسار Cloudflare غير صالح');
  const headers={authorization:`Bearer ${cleanToken}`,accept:'application/json'};
  let payloadBody;
  if(m!=='GET'&&m!=='HEAD'){
    if(Array.isArray(multipart)&&multipart.length>0){
      const boundary=`----VantaraCF${Date.now().toString(16)}${Math.random().toString(16).slice(2,10)}`;
      const bufs=[];
      for(const part of multipart){
        if(!part||typeof part.name!=='string'||!part.name)continue;
        const safeName=part.name.replace(/[\r\n"]/g,'');
        const safeFile=part.filename?String(part.filename).replace(/[\r\n"]/g,''):'';
        const partType=String(part.contentType||'application/octet-stream').replace(/[\r\n]/g,'');
        const disp=safeFile?`form-data; name="${safeName}"; filename="${safeFile}"`:`form-data; name="${safeName}"`;
        bufs.push(Buffer.from(`--${boundary}\r\nContent-Disposition: ${disp}\r\nContent-Type: ${partType}\r\n\r\n`,'utf8'));
        bufs.push(Buffer.from(String(part.value??''),'utf8'));
        bufs.push(Buffer.from('\r\n','utf8'));
      }
      bufs.push(Buffer.from(`--${boundary}--\r\n`,'utf8'));
      headers['content-type']=`multipart/form-data; boundary=${boundary}`;
      payloadBody=Buffer.concat(bufs);
    }else if(body!=null){
      headers['content-type']=String(contentType||'application/json');
      payloadBody=typeof body==='string'?body:JSON.stringify(body);
    }
  }
  const response=await fetchImpl(target.href,{method:m,headers,...(payloadBody!==undefined?{body:payloadBody}:{}),credentials:'omit',redirect:'error',signal:AbortSignal.timeout(60000)});
  const text=await response.text();
  return{status:response.status,ok:response.ok,text};
};

