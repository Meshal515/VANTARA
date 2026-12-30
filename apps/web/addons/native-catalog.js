/** Source-scoped bridge facade. Does not install, register, migrate, or assess playback health. */
const incompatible = (code, reason) => ({ status: 'incompatible', code, reason });
const failure = (code, message) => Object.assign(new Error(message), { code });
const aborted = () => new DOMException('ألغي طلب المصدر', 'AbortError');
async function nativeCall(run, signal) {
  if (signal?.aborted) throw aborted();
  if (!signal) return run();
  let abort;
  const cancellation = new Promise((_, reject) => {
    abort = () => reject(aborted());
    signal.addEventListener('abort', abort, { once: true });
  });
  try {
    const result = await Promise.race([Promise.resolve().then(() => {
      if (signal.aborted) throw aborted();
      return run();
    }), cancellation]);
    if (signal.aborted) throw aborted();
    return result;
  } finally { signal.removeEventListener('abort', abort); }
}
const validId = value => typeof value === 'string' && value.length > 0;

/** The manager delegates checks to the existing runtime, using source identity,
 * never a matching display name. No discovery or network check runs on mount. */
export async function diagnoseManagedAddon(record, {runtime, signal, plugins} = {}) {
  if(signal?.aborted)throw aborted();
  await nativeCall(()=>runtime.ready,signal);
  if(record.key && runtime.registry.list().some(x=>x.key===record.key))
    return runtime.diagnose(record.key,{signal});
  const result=await createNativeCatalog(record,{plugins,signal});
  if(result.status==='incompatible')return {checks:[{capability:'integration',state:'unsupported',message:result.reason}]};
  await nativeCall(()=>runtime.reloadSources?.(),signal);
  const sources=result.status==='ready'?[{sourceId:result.sourceId,name:record.name}]:result.sources;
  const checks=[];
  // Explicit checks are sequential and bounded; untouched sources remain untested.
  for(const [index,source] of sources.entries()){
    if(signal?.aborted)throw aborted();
    if(index>=6){checks.push({capability:'integration',state:'untested',sourceName:source.name,message:'لم يُفحص هذا المصدر ضمن هذه الدفعة.'});continue;}
    const canonical=runtime.registry.list().find(x=>x.sourceId===source.sourceId);
    if(!canonical){checks.push({capability:'integration',state:'failed',sourceName:source.name,message:'المصدر مثبت، لكن ربطه بسجل VANTARA غير متاح.'});continue;}
    try{
      const diagnosis=await runtime.diagnose(canonical.key,{signal});
      checks.push(...(diagnosis.checks||[]).map(check=>({...check,sourceName:source.name})));
    }catch(error){
      if(signal?.aborted||error.name==='AbortError')throw aborted();
      checks.push({capability:'integration',state:'failed',sourceName:source.name,message:'تعذّر تنفيذ الفحص من محرك VANTARA.'});
    }
  }
  return {checks};
}

import { desktopPlugin, isDesktop } from '../pwa/platform.js';

/**
 * Result: ready {addon,adapter,source,sourceId}, select-source {sources}, or incompatible {code,reason}.
 * plugins are the real Capacitor or Windows Desktop bridges, not a cross-source search facade.
 * sourceId selects only among the installed package's bridge-declared sources.
 */
export async function createNativeCatalog(record, {
  plugins, sourceId, signal,
} = {}) {
  const resolvedPlugins = plugins ?? globalThis.Capacitor?.Plugins ?? (isDesktop() ? globalThis.VantaraDesktopBridges : null) ?? {};
  const family = record?._store?.kind ?? record?.kind;
  const cloudstream = /cloudstream/i.test(String(record?.protocol ?? record?.engine ?? family));
  if (cloudstream) {
    let measured;
    try { measured = await nativeCall(() => resolvedPlugins.VantaraRuntime?.capabilities?.(),signal); }
    catch (error) { if(error.name==='AbortError')throw error; }
    if(measured?.cloudstream!==true || measured?.platform!=='android')
      return incompatible('UNSUPPORTED_NATIVE_ENGINE','محرك هذه الحزمة غير متاح على هذه المنصة.');
  }
  if (!['manga', 'anime', 'cinema'].includes(family))
    return incompatible('UNSUPPORTED_NATIVE_ENGINE', 'لا يوجد محرك تشغيل أصلي متوافق لهذه الإضافة في هذا الإصدار.');
  const manga = family === 'manga';
  if ((manga && record.anime === true) || (!manga && record.anime === false))
    return incompatible('WRONG_NATIVE_ENGINE', 'نوع الإضافة لا يطابق محرك المستودع.');
  const engineKey = manga ? 'ExtensionEngine' : 'AnimeEngine';
  const engine = resolvedPlugins[engineKey] ?? (!plugins ? desktopPlugin(engineKey) : null);
  const required = manga ? ['sources', 'catalogue', 'search', 'series', 'chapters', 'pages'] : ['sources', 'page', 'details', 'episodes'];
  if (!engine || required.some(method => typeof engine[method] !== 'function'))
    return incompatible('NATIVE_RUNTIME_UNAVAILABLE', 'واجهة تشغيل هذا المصدر غير متاحة على هذا الجهاز.');
  let declared;
  try { declared = await nativeCall(() => engine.sources(), signal); }
  catch (error) {
    if (error.name === 'AbortError') throw error;
    return incompatible('SOURCE_DISCOVERY_FAILED', 'تعذر قراءة المصادر من المحرك الأصلي.');
  }
  if (!Array.isArray(declared?.sources))
    return incompatible('INVALID_NATIVE_RESPONSE', 'لم يعرض المحرك بيان مصادر صالحًا.');
  const pkg = validId(record.pkg) ? record.pkg : null;
  const explicit = new Set([record.sourceId, ...(Array.isArray(record.sourceIds) ? record.sourceIds : [])].filter(validId));
  const matches = declared.sources.filter(row => {
    if (!validId(row?.id)) return false;
    if (cloudstream && !row.id.startsWith('addon|cs3|cs3_')) return false;
    const owner = row.pkg ?? row.extension?.pkg;
    if (pkg && owner) return owner === pkg;
    if (explicit.has(row.id)) return true;
    // Existing manga bridges explicitly declare these package-qualified IDs.
    // Anime user IDs are opaque: never derive user-<suffix> or compare display names.
    return manga && pkg && (row.id === pkg || row.id.startsWith(pkg + '#') || row.id.startsWith(pkg + '@'));
  });
  const choices = [...new Map(matches.map(row => [row.id, row])).values()];
  if (!choices.length || (sourceId && !choices.some(row => row.id === sourceId)))
    return incompatible('SOURCE_NOT_DECLARED', 'لم يعلن المحرك معرّف مصدر يطابق حزمة الإضافة المثبتة.');
  const alternatives = choices.map(row => ({ sourceId: row.id, name: row.label ?? row.name ?? row.id, pkg, content: manga ? 'manga' : row.content, enabled: row.enabled !== false }));
  // «فتح» يفتح المصدر مباشرة: المعرّف المحفوظ للإضافة، ثم المصدر العربي المفعّل، ثم أول مفعّل.
  // كانت الإضافة متعددة المصادر تُظهر قائمة اختيار بدل المصدر؛ البقية تبقى في alternatives للتبديل من داخله.
  const arabic = row => String(row.lang ?? '').toLowerCase() === 'ar' || /[\u0600-\u06FF]/.test(String(row.label ?? row.name ?? ''));
  const enabled = choices.filter(row => row.enabled !== false);
  const selected = choices.find(row => row.id === sourceId)
    ?? enabled.find(row => explicit.has(row.id))
    ?? enabled.find(arabic)
    ?? enabled[0]
    ?? choices[0];
  if (selected.enabled === false)
    return incompatible('NATIVE_SOURCE_DISABLED', typeof selected.disabledReason==='string' && selected.disabledReason.trim()
      ? selected.disabledReason.slice(0,300) : 'هذا المصدر معطّل في المحرك الأصلي.');
  const content = manga ? 'manga' : selected.content ?? record.content;
  if (!['manga', 'anime', 'cinema'].includes(content))
    return incompatible('SOURCE_CONTENT_UNDECLARED', 'لم يحدد المحرك نوع محتوى هذا المصدر.');
  const id = selected.id;
  const types = content === 'cinema' ? ['movie', 'series'] : [content];
  const item = value => {
    if (!value || typeof value !== 'object' || !validId(String(value.url ?? value.id ?? '')) || !validId(value.title ?? value.name) || (value.sourceId != null && value.sourceId !== id))
      throw failure('INVALID_NATIVE_RESPONSE', 'أعاد المحرك عملًا غير صالح أو تابعًا لمصدر آخر.');
    if (value.type != null && !types.includes(value.type))
      throw failure('INVALID_NATIVE_RESPONSE', 'نوع العمل لا يطابق محتوى المصدر.');
    return { ...value, sourceId: id, ...(content !== 'cinema' ? { type: content } : {}) };
  };
  const page = result => {
    const data = manga ? result : result?.page;
    const list = manga ? data?.mangas ?? data?.items : data?.items;
    if (!Array.isArray(list)) throw failure('INVALID_NATIVE_RESPONSE', 'لم يُرجع المصدر قائمة أعمال صالحة.');
    // صف تالف واحد (بلا عنوان، أو نوع آخر) لا يُسقط صفحة المصدر كلها: يُترك وحده. صفحة كل صفوفها تالفة خطأ صريح.
    const items = [];
    let rejected = null;
    for (const row of list) { try { items.push(item(row)); } catch (error) { rejected ??= error; } }
    if (rejected && !items.length) throw rejected;
    return { ...data, items, hasNextPage: data.hasNextPage ?? data.hasNext ?? false };
  };
  const invoke = (method, args, options = {}) => nativeCall(() => {
    if (typeof engine[method] !== 'function') throw failure('UNSUPPORTED_NATIVE_CAPABILITY', 'هذه الوظيفة غير متاحة من المحرك الأصلي.');
    return engine[method](args);
  }, options.signal);
  const listing = async (name, number = 1, query = '', options = {}) => {
    if (!Number.isInteger(number) || number < 1) throw failure('INVALID_NATIVE_REQUEST', 'رقم صفحة المصدر غير صالح.');
    const result = manga
      ? await invoke(name, { sourceId: id, page: number, ...(name === 'search' ? { query } : {}) }, options)
      : await invoke('page', { sourceId: id, listing: name, page: number, query }, options);
    return page(result);
  };
  const supportsLatest = selected.supportsLatest !== false;
  const adapter = {
    ...(supportsLatest && (!manga || typeof engine.latest === 'function') ? {
      home: (number, options) => listing('latest', number, '', options),
      latest: (number, options) => listing('latest', number, '', options),
    } : {}),
    catalogue: (number, options) => listing(manga ? 'catalogue' : 'popular', number, '', options),
    search: (query, number, options) => listing('search', number, String(query ?? ''), options),
  };
  if (cloudstream) adapter.resumeVerifiedPage = (replay, { tab, page: number, query }) => {
    if (replay?.sourceId !== id || replay.replayInput?.page !== number || !replay.result?.page) return null;
    const search = query || tab === 'search';
    if (search) return replay.replayedOperation === 'search' && replay.replayInput.query === query ? page(replay.result) : null;
    const section = /^section:(\d+)$/.exec(tab)?.[1];
    return replay.replayedOperation === 'catalogue' && replay.replayInput.section === (section == null ? undefined : Number(section))
      ? page(replay.result) : null;
  };
  if (!manga || typeof engine.popular === 'function') adapter.popular = (number, options) => listing('popular', number, '', options);
  // أقسام المصدر كما يعلنها هو (بلا طلب شبكة): أقسام CloudStream الرئيسية، و«آخر التحديثات» لإضافة Aniyomi إن أعلنته.
  // محرك أقدم بلا sections يبقى على الرائج والأحدث العامين.
  if (!manga && typeof engine.sections === 'function') {
    adapter.sections = async (options = {}) => {
      const result = await invoke('sections', { sourceId: id }, options);
      if (!Array.isArray(result?.sections)) throw failure('INVALID_NATIVE_RESPONSE', 'لم يُرجع المصدر أقسامًا صالحة.');
      return result.sections
        .filter(row => typeof row?.key === 'string' && /^(?:section:\d{1,3}|popular|latest)$/.test(row.key) && typeof row.name === 'string' && row.name.trim())
        .slice(0, 40)
        .map(row => ({ key: row.key, name: row.name.trim().slice(0, 80) }));
    };
    adapter.section = (key, number, options) => listing(key, number, '', options);
  }
  if (manga) {
    adapter.series = async (work, options) => {
      const result = await invoke('series', { sourceId: id, manga: item(work) }, options);
      if (!result || !Array.isArray(result.chapters)) throw failure('INVALID_NATIVE_RESPONSE', 'لم يُرجع المصدر تفاصيل وفصولًا صالحة.');
      return { ...result, manga: item(result.manga ?? work) };
    };
    adapter.chapters = async (work, options) => {
      const result = await invoke('chapters', { sourceId: id, manga: item(work) }, options);
      if (!Array.isArray(result?.chapters)) throw failure('INVALID_NATIVE_RESPONSE', 'لم يُرجع المصدر فصولًا صالحة.');
      return result.chapters;
    };
    adapter.pages = async (chapter, options) => {
      const result = await invoke('pages', { sourceId: id, chapter }, options);
      if (!Array.isArray(result?.pages)) throw failure('INVALID_NATIVE_RESPONSE', 'لم يُرجع المصدر صفحات صالحة.');
      return result.pages;
    };
  } else {
    if(cloudstream && typeof resolvedPlugins.VantaraRuntime?.seasons==='function')adapter.seasons=async(work,options={})=>{
      const result=await nativeCall(()=>resolvedPlugins.VantaraRuntime.seasons({anime:item(work)}),options.signal);
      if(!Array.isArray(result?.seasons))throw failure('INVALID_NATIVE_RESPONSE','لم يُرجع المصدر قائمة مواسم صالحة.');
      return result.seasons.map(season=>{
        const value=item(season),number=value.requestedSeason;
        if(!Number.isInteger(number)||number<0)throw failure('INVALID_NATIVE_RESPONSE','أعاد المصدر موسمًا بلا رقم صالح.');
        return {...value,season:number};
      });
    };
    adapter.series = async (work, options) => {
      const result = await invoke('details', { anime: item(work) }, options);
      return { work: item(result?.anime) };
    };
    adapter.episodes = async (work, options) => {
      const result = await invoke('episodes', { anime: item(work) }, options);
      if (!Array.isArray(result?.episodes)) throw failure('INVALID_NATIVE_RESPONSE', 'لم يُرجع المصدر حلقات صالحة.');
      return result.episodes;
    };
  }
  const capabilities = [...(adapter.home ? ['home'] : []), 'search', 'details', ...(manga ? ['pages'] : ['episodes'])];
  const baseUrl = selected.baseUrl ?? selected.domain ?? record.baseUrl ?? record.homepage ?? null;
  const addon = {
    // The caller must resolve this sourceId in the refreshed runtime registry before opening works.
    key: `core|${id}`,
    sourceId: id, pkg, name: selected.label ?? selected.name ?? record.name ?? id,
    version: record.version ?? selected.version ?? '', iconUrl: record.iconUrl ?? selected.iconUrl ?? null,
    homepage: baseUrl, baseUrl, supportsLatest, protocol: 'native', enabled: true, bundled: false, user: true, contentTypes: types, capabilities,
    compatibility: { apk: true, apkCapabilities: capabilities, pwa: false, desktop: isDesktop() || Boolean(desktopPlugin(engineKey)) },
  };
  return { status: 'ready', addon, adapter, source: adapter, sourceId: id, alternatives };
}
