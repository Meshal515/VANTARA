import { desktopPlugin } from '../pwa/platform.js';
/** Explicit verification UI. Background events never launch native Activities. */
const validHost = value => typeof value === 'string' && value.length <= 253 && /^[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?$/i.test(value) && value.includes('.') && !/^\d+(?:\.\d+){3}$/.test(value) && !/\.(?:local|internal|localhost|invalid|lan)$/i.test(value);
// Native reason codes stay available for diagnostics; only these local messages
// enter the UI. Never echo a source URL, bridge exception or cookie value.
export function verificationMessage(result={}) {
  // «إلغاء» من المستخدم وحده يقال إلغاءً؛ إغلاق الصفحة لسبب آخر يقول سببه
  if(result.state==='cancelled'&&(!result.reason||result.reason==='user_cancelled'))return 'أُلغي التحقق. يمكنك المحاولة من جديد.';
  const messages={
    unsupported_webview:'إصدار Android لا يدعم صفحة التحقق المعزولة. استخدم مصدرًا آخر.',
    unsupported_profile:'حدّث Android System WebView لدعم جلسة تحقق منفصلة لهذا المصدر. بقيت جلساتك محفوظة.',
    isolation_unavailable:'تعذّر عزل صفحة التحقق بأمان. بقيت جلساتك محفوظة.',
    renderer_gone:'توقفت صفحة التحقق. بقي المصدر مثبتًا ويمكنك إعادة المحاولة بنفسك.',
    webview_unavailable:'تعذّر فتح صفحة التحقق. تحقق من تحديث Android System WebView.',
    timeout:'انتهت مهلة التحقق. يمكنك إعادة المحاولة بنفسك.',
    network_blocked:'الموقع محجوب على شبكتك. جرّب شبكة أخرى أو VPN ثم أعد المحاولة.',
    network_error:'تعذّر تحميل صفحة التحقق من المصدر. حاول لاحقًا.',
    tls_error:'تعذّر تأمين الاتصال بالمصدر بسبب شهادة الموقع.',
    navigation_blocked:'انتقلت صفحة التحقق إلى نطاق آخر؛ أُوقفت لحماية جلستك.',
    unsafe_endpoint:'عنوان صفحة التحقق غير مدعوم بأمان.',
    invalid_endpoint:'عنوان صفحة التحقق غير صالح.',
    cookie_rejected:'اكتمل عرض التحقق، لكن تعذّر حفظ جلسته.',
    cookie_store_unavailable:'تعذّر حفظ جلسة التحقق. لم تُحذف جلساتك الحالية.',
    launch_failed:'تعذّر فتح صفحة التحقق. يمكنك إعادة المحاولة بنفسك.',
    interrupted:'توقفت جلسة التحقق قبل اكتمالها.',
    proxy_unavailable:'تعذّر فتح مسار شبكة المصدر لصفحة التحقق. حدّث Android System WebView.',
    still_challenged:'الموقع لم يقبل التحقق بعد. افتحه من جديد وأكمل التحدي حتى تظهر صفحة الموقع.',
    // الحكم الأخير من الموقع نفسه (طلب المحرك بعد نقل الجلسة)، لا من إغلاق الصفحة
    unconfirmed:'اكتمل التحقق في الصفحة، لكن تعذّر الوصول إلى الموقع للتأكد من قبوله. أعد المحاولة بعد قليل.',
    no_clearance:'فتح الموقع في صفحة التحقق دون أن يصدر جلسة تحقق، فلا شيء يُنقل للمحرك. قد يرفض الموقع المحرك ببصمة الاتصال لا بالكوكي.',
    no_session_cookie:'لم تُصدر صفحة التحقق أي جلسة يمكن نقلها للمحرك.',
    cookie_scope_mismatch:'انتهت صفحة التحقق على موقع آخر؛ لم تُنقل جلستها حماية لحسابك.',
  };
  return Object.hasOwn(messages,result.reason)?messages[result.reason]:'لم يكتمل التحقق. يمكنك المحاولة من جديد.';
}
export function nativeVerificationPlugin() {
  // ويندوز: الإضافة نفسها بشكلها من جسر سطح المكتب (desktop/boot.js) وصفحة تحقق ظاهرة من العملية الرئيسية
  if (globalThis.Capacitor?.getPlatform?.() === 'android') return globalThis.Capacitor?.Plugins?.Verification ?? null;
  return desktopPlugin('Verification');
}
export function isSourceChallenge(error) {
  const code = String(error?.code ?? '');
  return error?.needsHuman === true || error?.data?.needsHuman === true
    || ['VERIFICATION_REQUIRED', 'SITE_VERIFICATION'].includes(code)
    || /(?:^|\.)CloudflareBypassException$/.test(code) && (!error?.message || /^Cloudflare wants a human check for /i.test(error.message));
}

const siteOf = host => { const parts = String(host ?? '').toLowerCase().split('.'); return parts.slice(-(parts.at(-1)?.length === 2 && /^(?:co|com|net|org|gov|edu|ac|or|ne|go)$/.test(parts.at(-2)) ? 3 : 2)).join('.'); };
/** المضيفان موقع واحد: كوكي التحقق يصل كل نطاقات الموقع الفرعية. */
export const sameSite = (a, b) => Boolean(a && b) && siteOf(a) === siteOf(b);

/**
 * موقع أُكمل تحققه: كل شاشة تنتظره تعيد طلبها وحدها، بلا ضغطة ثانية. `fn({host, sourceId, kind})`، ويرجع دالة إلغاء.
 * تحقق مصدر CloudStream يخص ذلك المصدر وحده (`kind: 'cloudstream'`).
 */
const verifiedListeners = new Set();
export function onSourceVerified(fn) {
  verifiedListeners.add(fn);
  return () => verifiedListeners.delete(fn);
}
function announceVerified(item) {
  const event = Object.freeze({ host: String(item.host).toLowerCase(), sourceId: item.sourceId ?? null, kind: item.kind ?? null });
  for (const fn of [...verifiedListeners]) { try { fn(event); } catch { /* شاشة معطوبة لا توقف غيرها */ } }
}
/** هل يخص هذا التحقق مصدرًا بمعرّفه ومضيفاته؟ */
export const verificationCovers = (event, { sourceId = null, hosts = [] } = {}) =>
  Boolean(event.sourceId && event.sourceId === sourceId) || event.kind !== 'cloudstream' && hosts.some(host => sameSite(host, event.host));

export function createSourceVerification({plugin=nativeVerificationPlugin(),runtimePlugin=globalThis.Capacitor?.Plugins?.VantaraRuntime}={}) {
  let closed = false, ledgerRevision = 0;
  const pending = new Map(), active = new Map(), handles = [], listeners = new Set();
  // موقع واحد = طلب واحد، إلا CloudStream: جلسة كل مصدر له وحده، فطلبه بصفه (كما في السجل الأصلي)
  const keyOf = (item) => { const host = item.host.toLowerCase(); return item.kind === 'cloudstream' && item.sourceId ? `${host}|${item.sourceId}` : host; };
  const find = (host, sourceId = null) => {
    const rows = [...pending.values()].filter(item => item.host === String(host).toLowerCase());
    return (sourceId && rows.find(item => item.sourceId === sourceId)) || pending.get(String(host).toLowerCase()) || rows[0] || null;
  };
  const snapshot = () => [...pending.values()].map(({retry, ...item}) => ({...item}));
  function render() {
    if (closed) return;
    const rows = snapshot();
    for (const listener of listeners) {
      try { listener(rows); } catch { /* Observers cannot break verification. */ }
    }
  }
  function require(item) {
    if (closed || !validHost(item?.host)) return;
    const host = item.host.toLowerCase(), key = keyOf(item), previous = pending.get(key), job = active.get(key);
    if (job?.replaying && item.state === 'required') { job.rechallenged = true; job.rechallengeItem = {...item,host}; return; }
    ledgerRevision++;
    if (!previous && pending.size >= 24) pending.delete(pending.keys().next().value);
    pending.set(key, {
      ...previous, ...item, host, verifying: !!job || item.state === 'active',
      message: ['expired', 'failed', 'cancelled'].includes(item.state) ? verificationMessage(item) : null,
    });
    render();
  }
  function begin(host, { retry, sourceId = null } = {}) {
    host = String(host).toLowerCase();
    const item = find(host, sourceId), key = item ? keyOf(item) : host;
    if (active.has(key)) return active.get(key).promise;
    if (closed || !plugin || !item) return Promise.resolve({ok:false,error:'التحقق غير متاح لهذا المصدر'});
    if (active.size) return Promise.resolve({ok:false,error:'تحقق آخر مفتوح الآن. أكمله ثم أعد المحاولة.'});
    const job = { replaying: false, rechallenged: false };
    const failed = (reason) => {
      require({...item,state:'failed',reason});
      return {ok:false,state:'failed',reason,error:verificationMessage({reason})};
    };
    job.promise = Promise.resolve().then(async () => {
      try {
        const privateRuntime = item.kind === 'cloudstream';
        const result = privateRuntime
          ? await (runtimePlugin?.verify?.({host, ...(item.sourceId ? {sourceId: item.sourceId} : {})}) ?? Promise.reject(new Error('Private verification unavailable')))
          : await plugin.begin({host});
        if (closed || job.discarded) return {ok:false,cancelled:true};
        if (result?.host !== host || result?.state !== 'verified' || privateRuntime && result.ok !== true) {
          const failure = result?.host === host && result.state !== 'verified' ? result : {state:'failed',reason:'invalid_result'};
          require({...item,state:failure.state,reason:failure.reason});
          return {...failure,ok:false,error:verificationMessage(failure)};
        }
        announceVerified(item);
        // CloudStream already replays its scoped operation on the native bridge.
        // A foreground consumer may reuse that result or restore a different operation.
        const resume = retry ?? (!privateRuntime ? item.retry : null);
        if (!resume) {
          pending.delete(key);
          // كما في 224: اكتمل التحقق ونُقلت الجلسة؛ قبول الموقع يُعرف حين يُعاد طلب المصدر، لا يُدّعى هنا
          return privateRuntime ? result : {ok:true,...result};
        }
        job.replaying = true;
        let retried;
        try { retried = await resume(result); }
        catch (error) {
          if (closed || job.discarded) return {ok:false,cancelled:true};
          if (job.rechallenged || isSourceChallenge(error)) return failed('still_challenged');
          pending.delete(key);
          return {ok:false,verified:true,error:'اكتمل التحقق، لكن تعذّر إعادة تحميل المحتوى'};
        }
        if (closed || job.discarded) return {ok:false,cancelled:true};
        if (retried?.needsHuman || (job.rechallenged && retried?.ok !== true)) return failed('still_challenged');
        pending.delete(key);
        // A completed content request is not invalidated by another pending request.
        // Keep that request visible; do not mark the entire host as accepted.
        if (job.rechallengeItem) { job.replaying = false; require(job.rechallengeItem); }
        return retried ?? {ok:true,...result};
      } catch (error) {
        if (closed || job.discarded) return {ok:false,cancelled:true};
        return failed(isSourceChallenge(error) ? 'still_challenged' : error?.code === 'VERIFICATION_NOT_PENDING' ? 'timeout' : 'launch_failed');
      } finally {
        active.delete(key);
        const latest = pending.get(key);
        if (latest) latest.verifying = false;
        render();
      }
    });
    active.set(key, job);
    require({...item});
    return job.promise;
  }
  function state(item) {
    if (closed || !validHost(item?.host)) return;
    if (item.state === 'discarded') {
      ledgerRevision++;
      const key = keyOf(item);
      const job = active.get(key);
      if (job) job.discarded = true;
      pending.delete(key);
      render();
    } else if (item.state === 'verified') {
      const key = keyOf(item);
      if (!active.has(key)) { ledgerRevision++; pending.delete(key); render(); announceVerified(item); }
    } else if (['active', 'required', 'expired', 'failed', 'cancelled'].includes(item.state)) require(item);
  }
  async function refresh() {
    if (!plugin || closed) return;
    const revision = ledgerRevision;
    try {
      const out = await plugin.pending();
      // A complete native snapshot is authoritative, but not if a newer event
      // changed the ledger while the bridge call was in flight.
      if (closed || !Array.isArray(out?.pending) || revision !== ledgerRevision) return;
      const rows = out.pending.filter(item => validHost(item?.host));
      const keys = new Set(rows.map(keyOf));
      let removed = false;
      for (const key of pending.keys()) {
        if (!keys.has(key) && !active.has(key)) {
          pending.delete(key);
          removed = true;
        }
      }
      if (removed) { ledgerRevision++; render(); }
      for (const item of rows) {
        const previous = pending.get(keyOf(item));
        if (!previous || previous.token !== item.token) require(item);
      }
    } catch { /* The previous observation remains visible if the bridge is unavailable. */ }
  }
  async function beginSource({host, domains = [], sourceId, sourceName, retry, isActive = () => true} = {}) {
    await ready;
    await refresh();
    if (!isActive()) return {ok:false,cancelled:true};
    const hosts = new Set(domains.map(value => {
      try { return new URL(value?.url ?? value).hostname.toLowerCase(); } catch { return null; }
    }).filter(Boolean));
    const rows = snapshot();
    const byId = sourceId ? rows.filter(item => item.sourceId === sourceId) : [];
    const byName = sourceName ? rows.filter(item => item.sourceName?.trim().toLowerCase() === sourceName.trim().toLowerCase()) : [];
    const item = host ? find(host, sourceId) : byId.length === 1 ? byId[0]
      : rows.find(row => hosts.has(row.host) && (!row.sourceId || row.sourceId === sourceId)) ?? (byName.length === 1 ? byName[0] : null);
    if (!item) return {ok:false,missing:true,error:'لا يوجد طلب تحقق مسجّل لهذا المصدر الآن.'};
    return begin(item.host, {retry, sourceId: item.sourceId ?? sourceId});
  }
  const ready = (async () => {
    if (!plugin) return;
    await Promise.all(['required','state'].map(async name => {
      try {
        const handle = await plugin.addListener(name,name === 'required' ? require : state);
        if (closed) await handle?.remove?.(); else handles.push(handle);
      } catch { /* Optional old bridge. */ }
    }));
    await refresh();
  })();
  return {
    ready,require,begin,beginSource,list:snapshot,
    subscribe(listener) {
      if (typeof listener !== 'function' || closed) return () => {};
      listeners.add(listener);
      try { listener(snapshot()); } catch {}
      return () => listeners.delete(listener);
    },
    close() {
      if (closed) return;
      closed = true;
      pending.clear(); listeners.clear();
      for (const handle of handles) void Promise.resolve(handle?.remove?.()).catch(() => {});
      handles.length = 0;
    },
  };
}

/** Existing anime Verify button: choose the exact source domain, then one retry. */
export async function verifySourceDomains({domains,sourceId=null,sourceName,retry,plugin=nativeVerificationPlugin(),runtimePlugin=globalThis.Capacitor?.Plugins?.VantaraRuntime}={}) {
  if(!plugin)return {ok:false,error:'التحقق داخل التطبيق يحتاج نسخة Android محدثة'};
  try{
    const hosts=new Set((domains??[]).map(url=>{try{return new URL(url).hostname.toLowerCase();}catch{return null;}}).filter(Boolean));
    const out=await plugin.pending(),rows=out?.pending??[],match=(sourceId&&rows.find(x=>x.sourceId===sourceId))||rows.find(x=>hosts.has(x.host));
    if(!match)return {ok:false,error:'لا يوجد تحدي تحقق مسجّل لهذا المصدر. أعد فحصه أولًا.'};
    const result=match.kind==='cloudstream'
      ? await (runtimePlugin?.verify?.({host:match.host,...(match.sourceId?{sourceId:match.sourceId}:{})}) ?? Promise.reject(new Error('Private verification unavailable')))
      : await plugin.begin({host:match.host});
    if(result?.host!==match.host||result?.state!=='verified')return {ok:false,...(result?.host===match.host&&result?.reason==='network_blocked'?{reason:result.reason}:{}),error:verificationMessage(result?.host===match.host?result:{})};
    announceVerified(match);
    return match.kind!=='cloudstream'&&typeof retry==='function'?await retry():{ok:true};
  }catch{return {ok:false,error:`تعذّر التحقق من ${sourceName||'المصدر'}`};}
}
