import { basename } from 'node:path';

/** سطر أوامر rqbit (خيارات rqbit 9.0.1 كما في crates/rqbit/src/main.rs لذلك الإصدار). */
export function engineArgs({apiPort,listenPort,dir,dhtPersistence=true}) {
  if (!Number.isSafeInteger(apiPort) || !Number.isSafeInteger(listenPort) || listenPort < 1 || listenPort > 65535 || typeof dir !== 'string') throw new Error('إعداد محرك التورنت غير صالح');
  // LSD يبقى معطلًا (لا إعلان في الشبكة المحلية، مثل أندرويد). UPnP مفعّل: rqbit يطلب من الراوتر
  // فتح منفذ الاستماع بعقد 60 ث يجدده كل 30 ث، فيصل إلينا مشاركون خلف NAT؛ وينتهي العقد بعد الإغلاق.
  // --listen-port صريح: القيمة 0 يحوّلها «server start» إلى 4240 الثابت، فيتعارض مع أي rqbit آخر.
  return ['-v','error','--http-api-listen-addr',`127.0.0.1:${apiPort}`,'--disable-lsd','--listen-port',String(listenPort),
    ...(dhtPersistence ? [] : ['--disable-dht-persistence']),'server','start',dir,'--disable-persistence'];
}
/**
 * سطر أوامر محرك libtorrent الأصلي (tools/torrent-host/vantara-torrent.cpp): نفس واجهة rqbit المحلية.
 * --parent-pid: يخرج المحرك إن مات VANTARA (لا عملية يتيمة تحجز المنفذ والقرص). --state-dir: جدول DHT المحفوظ.
 */
export function libtorrentArgs({apiPort,listenPort,dir,stateDir,parentPid=process.pid,testPeer=null}) {
  if (!Number.isSafeInteger(apiPort) || !Number.isSafeInteger(listenPort) || listenPort < 1 || listenPort > 65535 || typeof dir !== 'string') throw new Error('إعداد محرك التورنت غير صالح');
  // testPeer: خيار اختبار يمرَّر برمجيًا فقط (لا متغير بيئة)؛ يفتح الشبكة المحلية لباذر الاختبار وحده
  if (testPeer != null && !/^127\.0\.0\.1:\d{1,5}$/.test(testPeer)) throw new Error('باذر الاختبار يجب أن يكون محليًا');
  return [`--api-port=${apiPort}`,`--listen-port=${listenPort}`,`--dir=${dir}`,...(stateDir?[`--state-dir=${stateDir}`]:[]),`--parent-pid=${parentPid}`,...(testPeer?['--allow-private-peers',`--test-peer=${testPeer}`]:[])];
}
/**
 * ترتيب المحركات: libtorrent أولًا (قرار المشروع: مستوى APK)، وrqbit احتياطًا دائمًا. libtorrent يُتخطى إن
 * لم يُرفق، أو طُلب rqbit صراحة (VANTARA_TORRENT_ENGINE=rqbit)، أو انهار في هذه الجلسة قبل قليل.
 */
export function engineOrder({binaries,preference=process.env.VANTARA_TORRENT_ENGINE,libtorrentBlockedUntil=0,now=Date.now()}) {
  const order=[];
  if(binaries?.libtorrent&&preference!=='rqbit'&&now>=libtorrentBlockedUntil)order.push('libtorrent');
  if(binaries?.rqbit&&preference!=='libtorrent-only')order.push('rqbit');
  return order;
}
export function selectTorrentFile(files, candidate) {
  if (!Array.isArray(files) || !files.length) throw new Error('لم يعثر المحرك على ملفات التورنت');
  if (candidate.fileIdx != null) {
    if (!Number.isSafeInteger(candidate.fileIdx) || candidate.fileIdx < 0 || candidate.fileIdx >= files.length) throw new Error('fileIdx غير موجود في التورنت');
    return candidate.fileIdx;
  }
  if (candidate.filename) {
    const target=String(candidate.filename).replaceAll('\\','/');
    const exact=files.map((f,i)=>[f,i]).filter(([f])=>String(f.name).replaceAll('\\','/')===target);
    if(exact.length===1)return exact[0][1];
    const matches = files.map((f,i) => [f,i]).filter(([f]) => !target.includes('/')&&basename(String(f.name).replaceAll('\\','/')) === target);
    if (matches.length === 1) return matches[0][1];
    throw new Error('اسم ملف الفيديو المطلوب غير موجود أو يطابق أكثر من ملف؛ اختر fileIdx محددًا');
  }
  if (files.length === 1) return 0;
  // ملفات subtitles / nfo / screenshots ليست حلقات. اختر تلقائيًا فقط
  // حين يوجد فيديو واحد لا لبس فيه؛ وجود حلقتين يظل يحتاج fileIdx صريحًا.
  const videos = files.map((file,index) => ({file,index})).filter(({file}) =>
    Number.isSafeInteger(file?.length) && file.length > 0 &&
    /\.(?:mkv|mp4|m4v|webm|avi|mov|wmv|mpeg|mpg)$/i.test(String(file.name ?? '')));
  const nonSamples = videos.filter(({file}) => !/(?:^|[/\\])sample(?:s)?(?:[/\\]|[ ._(-])/i.test(String(file.name)));
  const unambiguous = nonSamples.length === 1 ? nonSamples : videos.length === 1 ? videos : [];
  if (unambiguous.length === 1) return unambiguous[0].index;
  throw new Error(`يلزم اختيار ملف محدد: ${files.slice(0,100).map((f,i)=>`${i}: ${String(f.name).slice(0,160)}`).join(' | ')}`);
}
