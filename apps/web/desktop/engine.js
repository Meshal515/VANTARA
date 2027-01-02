import { allowedStreams } from '../lib/tune/torrent.js';
import { alignEpisode, identifiesEpisode, movieListing } from '../lib/episode-align.js';
import { discoverSubtitles } from '../addons/subtitles.js';
import { createDesktopTogetherPlayer } from './together-player.js';
import { serverKey as serverKeyOf } from '../lib/together/lobby.js';
import { publicUrl } from '../addons/manifest.js';
import { freshTune, heardFromPlayer } from '../lib/tune/player.js';
import { parseRelease } from '../addons/release-info.js';

// Same quality, variant and swarm weights as Android StreamRanker/TorrentSwarm.
function playbackScore(candidate, session) {
  const quality = candidate.quality == null ? 0.2 : 0.5 - Math.abs(candidate.quality - session.quality) / 2000;
  const variant = candidate.variant === session.variant ? 0.6 : !candidate.variant || candidate.variant === 'UNKNOWN' ? 0.3 : 0;
  const container = ['hls','mp4'].includes(candidate.type) ? 0.2 : candidate.type === 'dash' ? 0.15 : 0;
  if (!candidate.infoHash && !candidate.magnet) return quality + variant + container;
  const info = parseRelease(candidate.name, candidate.title ?? candidate.label);
  const swarm = info.seeders == null ? 0 : info.seeders === 0 ? -1.5 : Math.min(1, Math.log10(info.seeders + 1) / 3);
  const bytes = candidate.videoSize > 0 ? candidate.videoSize : info.size;
  const heavy = bytes > 30 * 1024 ** 3 ? -0.6 : bytes > 15 * 1024 ** 3 ? -0.4 : bytes > 6 * 1024 ** 3 ? -0.15 : 0;
  return quality + variant + container + swarm + heavy;
}
/** AnimeEngine desktop: البيانات تأتي من adapter، واختيار التشغيل صريح. */
export function createDesktopEngine({ bridge = globalThis.VantaraDesktop, getRuntime } = {}) {
  const sessions = new Map(), listeners = new Map(), searches = new Map();
  const outbox = [], capturing = new Set();
  const emit = (name, event) => { for (const fn of listeners.get(name) ?? []) { try { fn(event); } catch { /* المستمع لا يوقف تنظيف الجلسة */ } } };
  const snapshot = s => ({ copies: [...s.copies.values()], routes: [...s.routes.values()].map(r => ({ ...r, candidates: [...r.candidates] })), done: s.done, retryAt: 0 });
  const current = s => !s.closed && sessions.get(s.id) === s;
  const routeUpdate = (s, route) => {
    if (!current(s)) return;
    s.routes.set(route.id, route);
    if (s.quiet) return;
    emit('route', { session: s.id, route: { ...route }, retryAt: 0 });
  };
  const live = c => !Number.isFinite(c.expiresAt) || c.expiresAt > Date.now();
  // تجهيز مسبق: أفضل تورنت في الجلسة يبدأ تنزيل أوله وفهرسه في الخلفية قبل الضغط على تشغيل،
  // فيبدأ العرض من القرص (services.prewarmTorrent). مهلة قصيرة حتى يستقر ترتيب المرشحين.
  const schedulePrewarm = s => {
    // الورقة أعلنت «المقترح» (warm): هو ما يُسخَّن، لا أول ترتيب المحرك هنا (كان يختلف عنه فيُرمى التسخين)
    if (!bridge?.prewarmTorrent || s.playing || s.sheetTop || s.quiet) return;
    // مؤقت جارٍ يختار الأفضل لحظة انطلاقه: إعادة عدّه مع كل مرشح يصل كانت تؤجله ما دامت المرشحات تتوالى
    if (s.prewarmTimer) return;
    s.prewarmTimer = setTimeout(() => {
      s.prewarmTimer = null;
      if (!current(s) || s.playing) return;
      const c = choices(s)[0];
      if (!c?.infoHash) return;
      const key = `${c.infoHash}|${c.fileIdx ?? ''}`;
      if (s.prewarmKey === key) return;
      s.prewarmKey = key;
      void Promise.resolve(bridge.prewarmTorrent({ candidate: c })).catch(() => {});
    }, 1200);
  };
  const choices = (s, route = null) => [...s.candidates.values()].filter(c => (!route || c.route === route) && s.routes.get(c.route)?.state === 'READY')
    .filter(live)
    .sort((a, b) => playbackScore(b, s) - playbackScore(a, s));
  async function awaitChoice(s, generation) {
    const end=Date.now()+45000;
    while(current(s)&&generation===s.playGeneration&&!s.done&&!choices(s).length&&Date.now()<end)
      await new Promise(resolve=>setTimeout(resolve,50));
    return current(s)&&generation===s.playGeneration?choices(s)[0]:null;
  }
  const sessionOf = id => {
    const s = sessions.get(id);
    if (!s || s.closed) throw new Error('الجلسة انتهت؛ افتح السيرفرات من جديد');
    return s;
  };
  /**
   * كم شوهد فعلًا: من حيث استأنف، وما مشى به الفيديو بعدها. القفز لا يُحسب. القسمان يعلّمان «شوهدت» عند 80%، وكان ويندوز لا يرسل
   * النسبة فلا تُعلَّم حلقة ولا فيلم أبدًا (القراءة سطرًا سطرًا، 31 ديسمبر 2026).
   */
  function watchedOf(s, position) {
    const c = (s.cover ??= { base: position, seen: 0, last: position }), step = position - c.last;
    if (step > 0 && step <= 15_000) c.seen += step;
    c.last = position;
  }
  async function finish(s, { stop = false } = {}) {
    if (!current(s)) return;
    s.closed = true; dropNext(s); clearTimeout(s.prewarmTimer); s.controller.abort(); s.subtitleController?.abort(); sessions.delete(s.id);
    s.together?.close();emit('desktopTogether',{session:s.id,closed:true});
    s.snapshot?.release();
    if (s.playing) emit('playback', { ...s.context, session: s.id, ...s.progress, final: true });
    emit('sessionClosed', { session: s.id });
    if (stop && s.playing) await bridge.stopPlayback({ session: s.id });
  }
  /**
   * «اللحظة»: mpv نفسه موقوفًا على أول المقطع، ونافذته على مستطيل البطاقة. حين تكبر تصير هي المشغّل (play مع fromMoment):
   * لا عملية ثانية ولا تحميل ثانٍ، فلا سواد بين الاثنين. ما دامت لحظة لا يُسجَّل منها مشاهدة ولا تقدم.
   */
  const clipOf = s => { const a = s.playArgs; return a && Number(a.clipStart) >= 0 && Number(a.clipEnd) > Number(a.clipStart) ? { start: Number(a.clipStart), end: Number(a.clipEnd) } : null; };
  const tellMoment = (s, state, extra = {}) => emit('moment', { id: s.moment.id, state, position: s.moment.position, ...extra });
  /** إطار المشغّل الآن بعرض 1280 على الأكثر (نحو 100 كيلوبايت): `{ still, stillWidth, stillHeight }`، أو null. */
  async function framePicture(s) {
    const out = await bridge.momentStill({ session: s.id });
    if (!out?.available || !out.src) return null;
    const img = await createImageBitmap(await (await fetch(out.src)).blob());
    const k = Math.min(1, 1280 / Math.max(img.width, img.height)), canvas = new OffscreenCanvas(Math.round(img.width * k), Math.round(img.height * k));
    canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
    const bytes = new Uint8Array(await (await canvas.convertToBlob({ type: 'image/webp', quality: 0.82 })).arrayBuffer());
    let text = '';
    for (let i = 0; i < bytes.length; i += 32_768) text += String.fromCharCode(...bytes.subarray(i, i + 32_768));
    return { still: `data:image/webp;base64,${btoa(text)}`, stillWidth: canvas.width, stillHeight: canvas.height };
  }
  async function momentStill(s) {
    const id = s.moment?.id;
    const out = await Promise.resolve(bridge.momentStill?.({ session: s.id })).catch(() => null);
    if (current(s) && s.moment?.id === id && out?.available) tellMoment(s, s.moment.state, { still: out.src });
  }
  function momentEvent(s, event) {
    const m = s.moment;
    if (event.type === 'playback/ready') { s.nativeReady = true; m.state = 'ready'; tellMoment(s, 'ready', { buffered: 1 }); void momentStill(s); }
    else if (event.type === 'playback/progress') {
      if (Number.isFinite(event.position)) m.position = s.progress.position = event.position;
      if (Number.isFinite(event.duration)) s.progress.duration = event.duration;
      if (m.state === 'loading') tellMoment(s, 'loading', { buffered: (Number(event.aheadMs) || 0) / Math.max(1000, m.end - m.start) });
      else if (m.state === 'playing') tellMoment(s, 'playing');
    } else if (event.type === 'playback/pause') {
      if (!s.nativeReady || m.state === 'ended') return;
      const next = event.paused ? (m.state === 'ready' ? 'ready' : 'paused') : 'playing';
      if (next !== m.state) { m.state = next; tellMoment(s, next); if (next === 'paused') void momentStill(s); }
    } else if (event.type === 'playback/ended') { if (event.ended === true && m.end > m.start) { m.state = 'ended'; m.position = m.end; tellMoment(s, 'ended'); void momentStill(s); } }
    else if (event.type === 'playback/action') emit('momentTap', { id: m.id, action: event.action === 'close' ? 'pause' : 'grow' });
    else if (event.type === 'playback/error' || event.type === 'playback/closed') { emit('moment', { id: m.id, state: 'failed' }); s.moment = null; s.playing = false; void finish(s); }
  }
  bridge?.onEvent?.(event => {
    const s = sessions.get(event.session);
    if (s?.moment && current(s)) return momentEvent(s, event);
    if (!s || !s.playing || !current(s)) return;
    if (event.type === 'playback/closed' && (s.recoverableError || s.recovering)) return;
    if (event.type === 'playback/closed' && s.ignorePreviousClose) { s.ignorePreviousClose = false; return; }
    if(event.type==='playback/ready'){
      s.nativeReady=true;
      { const clip=clipOf(s); if(clip)void bridge.playbackCommand({session:s.id,command:'moment',value:{end:clip.end}}).catch(()=>{}); }
      // ما ضبطه في الإعدادات أولًا، ثم ما غيّره في هذه الجلسة
      for(const [command,value]of playerDefaults(s))void bridge.playbackCommand({session:s.id,command,value}).catch(()=>{});
      for(const [command,value]of Object.entries(s.playerPreferences??{})){if(command==='speed'&&s.together)continue;void bridge.playbackCommand({session:s.id,command,value}).catch(()=>{});}
      if(s.resumeAfterDetach){s.resumeAfterDetach=false;void bridge.playbackCommand({session:s.id,command:'pause',value:false}).catch(()=>{});}
    }
    s.together?.progressEvent(event);
    emit('desktopPlayback', event);
    if (event.type === 'playback/progress') {
      if(Number.isFinite(event.position)){watchedOf(s,event.position);s.progress.position=event.position;}
      if(Number.isFinite(event.duration))s.progress.duration=event.duration;
      if(s.cover&&s.progress.duration>0)s.progress.watchedRatio=Math.min(1,(s.cover.base+s.cover.seen)/s.progress.duration);
      emit('playback', { ...s.context, ...s.progress, session: s.id, final: false });
      prepareNext(s);
    } else if (event.type === 'playback/error') {
      if (s.recovering || s.starting) return;
      const failed = s.candidates.get(s.playArgs?.candidate);
      if (failed) routeUpdate(s, {...s.routes.get(failed.route), state:'FAILED', reason:event.message ?? 'تعذر تشغيل الفيديو'});
      const next = choices(s)[0];
      if (!next && !s.done) {
        s.recovering=true;
        const generation=s.playGeneration,position=s.progress.position ?? s.playArgs.position ?? 0;
        emit('desktopNotice',{session:s.id,message:'نجهّز سيرفرًا آخر…'});
        void awaitChoice(s,generation).then(async candidate=>{
          if(!current(s)||generation!==s.playGeneration)return;
          if(candidate)return engine.play({...s.playArgs,candidate:candidate.id,position});
          emit('playerError',{session:s.id,message:event.message ?? 'تعذّر التشغيل من كل السيرفرات المتاحة'});
          s.nativeReady=false;s.recoverableError=true;
        }).catch(()=>{}).finally(()=>{s.recovering=false;});
        return;
      }
      if (next) {
        s.recovering = true;
        emit('desktopNotice', {session:s.id,message:'تم التبديل إلى سيرفر آخر'});
        void engine.play({...s.playArgs,candidate:next.id,position:s.progress.position ?? s.playArgs.position ?? 0})
          .catch(() => {}).finally(() => {s.recovering=false;});
        return;
      }
      emit('playerError', { session: s.id, message: event.message ?? 'تعذر تشغيل الفيديو' });
      s.nativeReady=false;s.recoverableError=true;
    } else if (event.type === 'playback/closed') void finish(s);
  });
  /** أوامر mpv لما ضبطه الشخص: شكل الترجمة وملء الشاشة والسرعة. في الغرفة السرعة واحدة للجميع. */
  const playerDefaults=s=>{const p=s.playArgs?.tune?.player;return p?[['subtitle-style',p.subs],...(p.fill?[['video-fit','fill']]:[]),...(p.speed!==1&&!s.together?[['speed',p.speed]]:[])]:[];};
  /** اللحظة العاملة تصير المشغّل: الجلسة نفسها وmpv نفسه من حيث وقف، والطبقة تكبر من مستطيل البطاقة. */
  async function growMoment(s, c, args) {
    const { rect = null, position } = s.moment;
    s.moment = null;
    s.playArgs = { ...args };
    s.playRequestedAt = Date.now();
    s.subtitleController?.abort(); s.subtitleController = new AbortController();
    const generation = s.playGeneration = (s.playGeneration ?? 0) + 1;
    s.context = { animeId: args.animeId, episode: args.episode ?? s.episode, code: c.code };
    s.playing = true; s.nativeReady = true;
    emit('momentGrow', { session: s.id, title: args.title ?? 'VANTARA', rect, position: position ?? args.position ?? 0, duration: s.progress.duration ?? 0 });
    await bridge.playbackCommand({ session: s.id, command: 'moment', value: { end: clipOf(s)?.end ?? null, full: true } });
    await bridge.playbackCommand({ session: s.id, command: 'pause', value: false });
    void startSubtitles(s, c, args.subtitleIdentity, generation);
    return { started: true };
  }
  const sourceCall = (runtime, id, fn) => runtime.addons.sources.call
    ? runtime.addons.sources.call(id, fn)
    : fn(runtime.addons.sources.source(id));
  const fold = value => String(value ?? '').toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  const videoDefs = (runtime, content) => runtime.addons.sources.list(content).filter(d => d.content !== 'manga' && d.engine !== 'remote-addon');
  async function searchSource(runtime, def, query, signal) {
    if (signal?.aborted) return [];
    const fetch = () => sourceCall(runtime, def.id, source => source.search(query, { signal }));
    const result = runtime.store?.cached
      ? (await runtime.store.cached('source', `${def.id}|desktop-vsearch|${fold(query)}`, fetch, { ttlMs: 30 * 60 * 1000 })).value
      : await fetch();
    return (Array.isArray(result) ? result : []).filter(it => it && typeof it.title === 'string' && typeof (it.url ?? it.id) === 'string')
      .slice(0, 500).map(it => ({ ...it, sourceId: def.id }));
  }
  async function startCopies(s, copies) {
    const generation = s.prepareGeneration ?? 0, episode = s.episode, signal = s.controller.signal;
    const valid = () => current(s) && !signal.aborted && (s.prepareGeneration ?? 0) === generation;
    const runtime = await getRuntime(); await runtime.ready; await runtime.addons.ready;
    if (!valid()) return 0;
    const jobs = [];
    for (let copy of copies ?? []) {
      if (!copy?.sourceId) continue;
      if (copy.sourceId.startsWith('addon|')) copy = { ...copy, episode, identity: copy.identity ? { ...copy.identity, episode } : copy.identity };
      const key = `${copy.sourceId}|${copy.id ?? copy.url}`;
      if (s.copies.has(key)) continue;
      s.copies.set(key, copy);
      // محرك التورنت يستيقظ مع طلب الإضافات، لا مع الضغط على التشغيل (كـAnimeEngine.launchAddonRequest في أندرويد). لا تنزيل هنا
      if (copy.sourceId.startsWith('addon|')) void Promise.resolve(bridge?.warmTorrent?.()).catch(() => {});
      const source = runtime.addons.sources.source(copy.sourceId), def = runtime.addons.sources.def(copy.sourceId);
      if (!source || def?.content === 'manga') continue;
      const code = copy.sourceId.startsWith('addon|') ? 'ADDON' : (def?.code ?? copy.sourceId.slice(0, 3).toUpperCase());
      const base = { id: `${key}|episode:${episode}`, sourceId: copy.sourceId, sourceName: def?.label ?? copy.title ?? 'مصدر', server: copy.title ?? 'مصدر', code, quality: null, variant: s.variant, state: 'RESOLVING', candidates: [], probed: null, runtimeReady: false };
      routeUpdate(s, base);
      jobs.push((async () => {
        try {
          if (runtime.addons.sources.cooling?.(copy.sourceId)) throw new Error('المصدر يرتاح بعد أعطال؛ جرّب لاحقًا');
          const eps = await sourceCall(runtime, copy.sourceId, src => src.episodes(copy, { signal }));
          if (!valid()) return;
          const matches = eps.filter(e => Number(e.number) === episode && (copy.requestedSeason == null || e.season == null || Number(e.season) === Number(copy.requestedSeason)));
          // فيلم من صفحة بحلقات مرقّمة مختلفة (مسلسل أو مجموعة أفلام) ليس هذا الفيلم: لا «الحلقة 1» بدله
          if (episode < 0 && !movieListing(eps)) throw new Error(`صفحة المصدر فيها ${eps.length} حلقات: ليست هذا الفيلم`);
          const byNumber = episode < 0 ? eps[0] : matches.length === 1 ? matches[0] : null;
          if (!byNumber) throw new Error('الحلقة المطلوبة غير متاحة في هذا المصدر');
          // نفس الحلقة في كل المصادر: أول مصدر يحدد اسمها، ومصدر بترتيب آخر يعطي الحلقة بالاسم نفسه أو لا يُخلط
          const anchor = s.episodeAnchor?.episode === episode ? s.episodeAnchor.name : null;
          const aligned = episode < 0 ? { use: byNumber } : alignEpisode(anchor, byNumber, eps, copy.title);
          if (aligned?.skip) throw new Error(`الحلقة ${episode} في هذا المصدر حلقة أخرى (ترتيبه مختلف)`);
          const ep = aligned.use;
          if (episode >= 0 && !anchor && identifiesEpisode(ep.name, copy.title)) s.episodeAnchor = { episode, name: ep.name };
          const servers = await sourceCall(runtime, copy.sourceId, src => src.servers(ep, { signal }));
          if (!valid()) return;
          if (!servers.length) throw new Error('المصدر لا يوفر سيرفرات لهذا العمل');
          let count = 0;
          const seen = new Set();
          for (let index = 0; index < servers.length; index++) {
            if (!valid()) return;
            const server = servers[index]; if (server.unsupported) continue;
            let accepting = true;
            const publish = streams => {
              if (!accepting || !valid()) return;
              for (const st of allowedStreams(streams)) {
                if (!st || st.status && st.status !== 'RESOLVED' || !(st.url || st.infoHash || st.magnet)) continue;
                if (st.url) { try { publicUrl(st.url); } catch { continue; } }
                const key = `${st.url ?? st.infoHash ?? st.magnet}|${st.fileIdx ?? ''}|${st.quality ?? server.quality ?? ''}`;
                if (seen.has(key)) continue; seen.add(key);
                const id = count === 0 ? base.id : `${base.id}|${index}|${count}`; count++;
                const headers = { ...(st.headers ?? {}) };
                if (st.referer && !Object.keys(headers).some(k => k.toLowerCase() === 'referer')) headers.Referer = st.referer;
                const candidate = { ...st, headers, quality: st.quality ?? server.quality ?? null, id, route: id, sourceId: copy.sourceId, sourceName: base.sourceName, server: server.name, code: server.code ?? code, variant: server.variant ?? s.variant,
                  identity: st.identity ?? { ...copy.identity, externalIds: copy.externalIds, kind: copy.type ?? (def?.content === 'anime' ? 'anime' : undefined), season: ep.season ?? copy.requestedSeason, episode: ep.number } };
                s.candidates.set(id, candidate);
                routeUpdate(s, { ...base, id, server: server.name, code: candidate.code, quality: candidate.quality, label: st.title ?? st.filename ?? st.name ?? null, state: 'READY', runtimeReady: true, candidates: [id] });
                schedulePrewarm(s);
              }
            };
            try {
              const streams = await sourceCall(runtime, copy.sourceId, src => src.streams(server, publish, { signal }));
              publish(streams);
            } catch (error) { if (!count && index === servers.length - 1) throw error; }
            finally { accepting = false; }
          }
          if (valid() && !count) routeUpdate(s, { ...base, state: 'UNAVAILABLE', reason: 'المصدر لم يُرجع رابطًا صالحًا' });
        } catch (error) {
          if (valid()) routeUpdate(s, { ...base, state: 'UNAVAILABLE', reason: String(error?.message ?? error) });
        }
        if (valid()) { (s.finished ??= new Set()).add(key); s.onFinished?.(); }
      })());
    }
    s.running += jobs.length;
    await Promise.all(jobs);
    if (!valid()) return jobs.length;
    s.running -= jobs.length;
    if (s.running === 0) { s.done = true; if (!s.quiet) emit('prepared', { session: s.id, ...snapshot(s) }); }
    return jobs.length;
  }
  async function startSubtitles(s, candidate, identity, generation) {
    try {
      const runtime = await getRuntime(); await runtime.addons.ready;
      if (!current(s) || generation !== s.playGeneration) return;
      let context = { ...identity, ...Object.fromEntries(Object.entries(candidate.identity ?? {}).filter(([key, value]) => value != null && key !== 'externalIds')), externalIds: { ...identity?.externalIds, ...candidate.identity?.externalIds } };
      if (!['movie', 'series', 'anime'].includes(context.kind)) context.kind = identity?.kind;
      // Anime subtitle providers often index Kitsu/IMDb, not the visible title.
      // Enrich exact MAL/AniList mappings in the background; failure never blocks video.
      if (context.kind === 'anime' && !context.externalIds?.kitsu && typeof runtime.addons.enrichAnimeIdentity === 'function') {
        try { context = await runtime.addons.enrichAnimeIdentity(context, { signal: s.subtitleController.signal }); }
        catch { /* Keep existing identity when exact ID service is unavailable. */ }
      }
      if (!current(s) || generation !== s.playGeneration || s.subtitleController.signal.aborted) return;
      await discoverSubtitles({ identity: context, stream: candidate, providers: runtime.addons.subtitleProviders?.() ?? [], signal: s.subtitleController.signal,
        onHealth: (key, ok) => { if (!current(s) || generation !== s.playGeneration) return; const health = runtime.addons.registry.health; if (ok) health?.success?.(key, 'subtitles', 'desktop'); else health?.failure?.(key, 'subtitles', 'desktop'); },
        onResult: result => {
          if (!current(s) || generation !== s.playGeneration) return;
          void bridge.playbackCommand({ session: s.id, command: 'subtitle-register', value: { url: result.url, lang: result.lang, label: `${result.label} · ${result.provider}` } }).catch(() => {});
        } });
    } catch { /* تعطل مزود الترجمة لا يوقف الفيديو */ }
  }
  // ── الحلقة التالية ──
  // كان الانتقال يوقف الفيديو أولًا، ثم يسأل كل المصادر وينتظر أبطأها، ثم يفتح التورنت باردًا. الآن قبل النهاية بثلاث
  // دقائق تُجهَّز روابطها في جلسة صامتة (لا أحداث للواجهة)، ويُسخَّن تورنتها حين لا يحتاج التشغيل الحالي السرعة
  // (services.prewarmTorrent بدور next يرفض وإلا، فنعيد المحاولة). فشل التجهيز صامت: الانتقال يعمل كما كان.
  const NEXT_BEFORE_MS = 180_000, NEXT_RETRY_MS = 20_000, NEXT_SOURCES = 3;
  const episodeCopies = (s, n) => (s.episodeCopies ??= [...s.copies.values()]).map(copy => ({ ...copy, episode: n, identity: copy.identity ? { ...copy.identity, episode: n } : copy.identity }));
  /** أفضل خيار من مصدر الحلقة الحالية، بعد أن يعطي هذا المصدر كل خياراته (لا أول ما يصل منه). */
  const sameSource = (s, sourceId) => [...s.finished ?? []].some(key => key.startsWith(`${sourceId}|`)) ? choices(s).find(c => c.sourceId === sourceId) : undefined;
  function dropNext(s) {
    const next = s.next; if (!next) return;
    s.next = null; next.closed = true; next.controller.abort(); sessions.delete(next.id);
  }
  function prepareNext(s) {
    const { position, duration } = s.progress, playing = s.candidates.get(s.playArgs?.candidate);
    if (!(s.episode > 0) || !playing || s.episodeTransitioning || !(duration > 0) || !(position > 0) || duration - position > NEXT_BEFORE_MS) return;
    const n = s.episode + 1, total = Number(s.playArgs.total) || 0;
    if (total && n > total) return;
    if (s.next?.episode !== n) {
      dropNext(s);
      const next = s.next = { id: `${s.id}|next:${n}`, episode: n, quality: s.quality, variant: s.variant, quiet: true, copies: new Map(), routes: new Map(), candidates: new Map(), done: false, closed: false, playing: false, running: 0, controller: new AbortController(), progress: {}, warmAt: 0 };
      sessions.set(next.id, next);
      const copies = episodeCopies(s, n).sort((a, b) => Number(b.sourceId === playing.sourceId) - Number(a.sourceId === playing.sourceId)).slice(0, NEXT_SOURCES);
      void startCopies(next, copies).catch(() => {}).finally(() => { next.done = true; });
    }
    const next = s.next, pick = sameSource(next, playing.sourceId) ?? (next.done ? choices(next)[0] : undefined);
    if (!pick?.infoHash || !bridge?.prewarmTorrent || Date.now() - next.warmAt < NEXT_RETRY_MS) return;
    next.warmAt = Date.now();
    void Promise.resolve(bridge.prewarmTorrent({ candidate: pick, role: 'next' })).catch(() => {});
  }
  /** ينقل ما جُهّز إلى الجلسة: المصادر المكتملة فقط، والباقي يُسأل من جديد في مكانه. */
  function adoptNext(s, next) {
    for (const key of next.finished ?? []) {
      s.copies.set(key, next.copies.get(key)); (s.finished ??= new Set()).add(key);
      const own = id => id.startsWith(`${key}|episode:`);
      for (const [id, candidate] of next.candidates) if (own(id)) s.candidates.set(id, candidate);
      for (const [id, route] of next.routes) if (own(id)) routeUpdate(s, route);
    }
    s.episodeAnchor = next.episodeAnchor ?? s.episodeAnchor;
  }
  async function transitionEpisode(s,n) {
    const args=s.playArgs,c=s.candidates.get(args.candidate),coordinator=s.together,together=args.together;
    const transition=s.transitionGeneration=(s.transitionGeneration??0)+1;
    s.episodeTransitioning=true;
    const owned=()=>current(s)&&s.together===coordinator&&s.transitionGeneration===transition;
    const copies=episodeCopies(s,n),ahead=s.next?.episode===n?s.next:null;
    s.prepareGeneration=(s.prepareGeneration??0)+1;s.controller.abort();s.controller=new AbortController();s.running=0;
    try{
      s.subtitleController?.abort();s.ignorePreviousClose=true;await bridge.stopPlayback({session:s.id});if(!owned())return;
      s.episode=n;s.copies.clear();s.routes.clear();s.candidates.clear();s.finished=new Set();s.done=false;
      if(ahead)adoptNext(s,ahead);
      dropNext(s);
      // مصدر الحلقة الحالية يكفي للبدء؛ بقية المصادر تكمل وصولها إلى الورقة أثناء التشغيل
      const ready=new Promise(resolve=>{s.onFinished=()=>{if(sameSource(s,c?.sourceId))resolve();};});
      const rest=startCopies(s,copies);rest.catch(()=>{});
      if(!sameSource(s,c?.sourceId))await Promise.race([ready,rest]);
      if(!owned())return;const next=sameSource(s,c?.sourceId)??choices(s)[0];
      if(!next)throw new Error('لا يوجد مصدر للحلقة الجديدة؛ اختر مصدرًا من التطبيق');
      await engine.play({...args,together,candidate:next.id,episode:n,position:0,subtitleIdentity:args.subtitleIdentity?{...args.subtitleIdentity,episode:n}:null});
    }catch(error){if(owned()){coordinator?.failed();emit('desktopNotice',{session:s.id,message:error.message});}throw error;}
    finally{if(s.transitionGeneration===transition)s.episodeTransitioning=false;}
  }
  const engine = {
    async configure() { return { ok: true, errors: [] }; },
    async sources() { const r = await getRuntime(); await r.addons.ready; return { sources: r.addons.sources.list().filter(d => d.content !== 'manga').map(d => ({ id: d.id, name: d.label, content: d.content, enabled: true })) }; },
    async health() { return { records: [] }; },
    async search({ query, content = 'anime' }) {
      const runtime = await getRuntime(); await runtime.ready; await runtime.addons.ready;
      const lists = await Promise.all(videoDefs(runtime, content).map(def => searchSource(runtime, def, query).catch(() => [])));
      const works = new Map();
      for (const item of lists.flat()) { const key = fold(item.title), work = works.get(key) ?? { key, title: item.title, thumbnail: item.thumbnail ?? null, copies: [] }; if (!work.copies.some(c => c.sourceId === item.sourceId && c.url === item.url)) work.copies.push(item); works.set(key, work); }
      return { works: [...works.values()] };
    },
    async searchStream({ query, content = 'anime', searchId, timeoutMs = 25000 }) {
      searches.get(searchId)?.abort(); const controller = new AbortController(); searches.set(searchId, controller);
      void (async () => {
        const runtime = await getRuntime(); await runtime.ready; await runtime.addons.ready;
        await Promise.all(videoDefs(runtime, content).map(async def => {
          const started = Date.now(); let timer, items = [], error = null, skipped = false;
          try {
            if (runtime.addons.sources.cooling?.(def.id)) { skipped = true; throw new Error('المصدر يرتاح بعد أعطال'); }
            items = await Promise.race([searchSource(runtime, def, query, controller.signal), new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('لم يرد المصدر في الوقت المحدد')), Math.min(60000, Math.max(100, timeoutMs))); })]);
          } catch (e) { error = e.message ?? String(e); }
          finally { clearTimeout(timer); }
          if (!controller.signal.aborted && searches.get(searchId) === controller) emit('searchHit', { searchId, sourceId: def.id, items, error, skipped, ms: Date.now() - started });
        }));
        if (searches.get(searchId) === controller) { searches.delete(searchId); if (!controller.signal.aborted) emit('searchDone', { searchId }); }
      })().catch(() => { if (searches.get(searchId) === controller) { searches.delete(searchId); if (!controller.signal.aborted) emit('searchDone', { searchId }); } });
      return { searchId };
    },
    async cancelSearch({ searchId }) { searches.get(searchId)?.abort(); searches.delete(searchId); },
    async details({ anime }) { return { anime }; },
    async episodes({ anime }) { const r = await getRuntime(); await r.ready; await r.addons.ready; return { episodes: r.addons.sources.source(anime.sourceId) ? await sourceCall(r, anime.sourceId, source => source.episodes(anime)) : [] }; },
    async prepare({ copies = [], episode, quality = 1080, variant = 'SUB', session }) {
      const id = session ?? `desktop-${globalThis.crypto.randomUUID()}`;
      if (sessions.has(id)) await finish(sessions.get(id), { stop: true });
      const r = await getRuntime(); await r.addons.ready;
      const s = { id, episode: Number(episode), quality, variant, copies: new Map(), routes: new Map(), candidates: new Map(), done: false, closed: false, playing: false, running: 0, controller: new AbortController(), snapshot: r.addons.registry.snapshot(), progress: {} };
      sessions.set(id, s); void startCopies(s, copies).catch(error => { if (current(s)) { s.done = true; emit('prepared', { session: id, ...snapshot(s), error: error.message }); } });
      return { session: id, ...snapshot(s) };
    },
    async extend({ session, copies }) { const s = sessionOf(session); s.done = false; return { added: await startCopies(s, copies) }; },
    async routes({ session }) { const s = sessions.get(session); return s ? snapshot(s) : { routes: [], done: true, retryAt: 0 }; },
    async best({ session, prefer = null, waitMs = 45000 }) {
      const s = sessionOf(session), end = Date.now() + waitMs;
      while (!choices(s).length && !s.done && current(s) && Date.now() < end) await new Promise(resolve => setTimeout(resolve, 50));
      const c = choices(s).find(c => c.code === prefer) ?? choices(s)[0];
      return { candidate: c?.id ?? null, route: c?.route ?? null, code: c?.code ?? null };
    },
    /**
     * «المقترح» في ورقة السيرفرات تورنت: يُسخَّن هو (دور top)، ومرور الفأرة على صف آخر يسخّنه بدور hover فلا يرمي
     * «المقترح» (services.prewarmTorrent يحمل عدة تسخينات على المحرك الدائم). بعده لا يسخّن ترتيب المحرك هنا شيئًا آخر.
     */
    warm({ session, route, hover = false }) {
      const s = sessions.get(session);
      if (!s || s.closed || s.playing || !bridge?.prewarmTorrent) return { warming: false };
      const c = choices(s, route)[0];
      if (!c?.infoHash) return { warming: false };
      if (hover) { void Promise.resolve(bridge.prewarmTorrent({ candidate: c, role: 'hover' })).catch(() => {}); return { warming: true }; }
      s.sheetTop = true; clearTimeout(s.prewarmTimer); s.prewarmTimer = null;
      const key = `${c.infoHash}|${c.fileIdx ?? ''}`;
      if (s.prewarmKey !== key) { s.prewarmKey = key; void Promise.resolve(bridge.prewarmTorrent({ candidate: c, role: 'top' })).catch(() => {}); }
      return { warming: true };
    },
    /** الصفوف الظاهرة غير «المقترح» (بترتيب الورقة): تسخين خلفي صغير، والخدمة تحده باثنين. */
    warmBackground({ session, routes = [], stop = false }) {
      const s = sessions.get(session);
      if (stop || !s || s.closed || s.playing || !bridge?.prewarmTorrent) return { warming: 0 };
      let warming = 0;
      for (const route of (Array.isArray(routes) ? routes : []).slice(0, 2)) {
        const c = choices(s, route)[0];
        if (!c?.infoHash) continue;
        warming++;
        void Promise.resolve(bridge.prewarmTorrent({ candidate: c, role: 'background' })).catch(() => {});
      }
      return { warming };
    },
    async pick({ session, route }) { return { candidate: choices(sessionOf(session), route)[0]?.id ?? null }; },
    async playerState({session}) {
      const s=sessionOf(session);
      return {play:s.playArgs?.tune?.player??null,tune:s.playArgs?.tune?{work:s.playArgs.tune.work,ask:s.playArgs.tune.audio.ask}:null,clip:clipOf(s),title:s.playArgs?.title??'VANTARA',section:s.playArgs?.section??'anime',poster:s.playArgs?.poster??null,backdrop:s.playArgs?.backdrop??null,logo:s.playArgs?.logo??null,episode:s.context?.episode??s.episode,media:s.playArgs?.together?.session?.media??s.playArgs?.media??null,server:choices(s).find(c=>c.id===s.playArgs?.candidate)??null,candidate:s.playArgs?.candidate,position:s.progress.position??0,
        total:Number(s.playArgs?.total)||0,malId:s.playArgs?.malId??null,anilistId:s.playArgs?.section==='cinema'?null:s.playArgs?.animeId,canChangeEpisode:!s.together||s.playArgs?.together?.session?.room?.canControl===true,synced:!!s.together&&(s.playArgs?.together?.session?.room?.info?.mode??s.playArgs?.together?.session?.mode)==='sync',
        sources:[...s.candidates.values()].filter(c=>live(c)&&['READY','FAILED'].includes(s.routes.get(c.route)?.state)).map(c=>({id:c.id,key:s.routes.get(c.route)?.state==='READY'?serverKeyOf(c):null,label:[c.sourceName,c.server,c.quality?`${c.quality}p`:null,c.label].filter(Boolean).join(' · ')})),serverKey:serverKeyOf(s.candidates.get(s.playArgs?.candidate)),together:!!s.together,videoOffsetMs:s.together?.getVideoOffset()??0,
        // «رشّح الحلقة لصديق» (PlayerActivity.pickFriend): الأصدقاء كما مرّرتهم صفحة الأنمي، والسينما بلا ترشيح هنا
        canRecommend:s.playArgs?.section!=='cinema'&&!!s.playArgs?.animeId&&!!(s.playArgs?.presenceUserId??s.playArgs?.usageUserId),friends:(Array.isArray(s.playArgs?.friends)?s.playArgs.friends:[]).filter(f=>f?.userId).slice(0,200).map(f=>({userId:String(f.userId),displayName:String(f.displayName??'صديق'),...(f.kind==='group'?{kind:'group'}:{}),...(f.avatar?{avatar:String(f.avatar)}:{})})),
        // «اللحظة»: للقسمين، ولمن عنده من يستلمها، وخارج الغرفة (القفز فيها يحرّك الجميع)
        canMoment:!s.together&&!!s.playArgs?.animeId&&!!(s.playArgs?.presenceUserId??s.playArgs?.usageUserId)&&(Array.isArray(s.playArgs?.friends)?s.playArgs.friends:[]).some(f=>f?.userId),season:s.playArgs?.subtitleIdentity?.kind==='series'?s.playArgs?.subtitleIdentity?.season??null:null};
    },
    async playerCommand({session,command,value}) {
      const s=sessionOf(session);
      if(command==='speed'&&s.together&&(s.playArgs?.together?.session?.room?.info?.mode??s.playArgs?.together?.session?.mode)==='sync')throw new Error('السرعة تتبع مزامنة الغرفة');
      if(command==='pause'&&s.together?.playPause(!value))return;
      if(command==='seek'&&s.together?.seek(value))return;
      const result=await bridge.playbackCommand({session,command,value});
      if(['speed','volume','video-fit','subtitle-delay','subtitle-size','subtitle-position','subtitle-background'].includes(command))(s.playerPreferences??={})[command]=value;
      return result;
    },
    /** ضبط من لوحات المشغّل («الضبط»، «المزيد»): القيمة نفسها التي في الإعدادات. يرجع ضبط المشغّل الآن. */
    setPlay({session,id,value}) {
      const s=sessionOf(session),tune=s.playArgs?.tune;
      if(!tune||!heardFromPlayer({kind:'set',id,value}))return null;
      s.playArgs={...s.playArgs,tune:freshTune(tune)};
      if(id.startsWith('subs.'))void bridge.playbackCommand({session,command:'subtitle-style',value:s.playArgs.tune.player.subs}).catch(()=>{});
      return s.playArgs.tune.player;
    },
    /** اختيار من قائمتي الصوت والترجمة: «لهذا العمل» أو «دائمًا»، في ضبط الإعدادات نفسه. */
    keepTune({session,kind,lang,off,last,scope}) {
      const s=sessionOf(session),tune=s.playArgs?.tune;
      return Boolean(tune)&&heardFromPlayer({kind,lang,off,last,scope:scope==='always'?'always':'work',work:tune.work,section:tune.section,title:s.playArgs.title});
    },
    async changeEpisode({session,episode}) {
      const s=sessionOf(session),total=Number(s.playArgs?.total)||0;
      if(!Number.isSafeInteger(episode)||episode<1||(total&&episode>total))throw new Error('رقم الحلقة غير صالح');
      if(episode===s.context?.episode)return;
      if(s.together){
        const t=s.playArgs.together,room=t.session.room;
        if(room.status!=='live'||!room.canControl)throw new Error('المضيف يتحكم بتغيير الحلقة');
        room.command('load',{media:{...room.timeline?.media,key:`${t.mediaPrefix}#${episode}`,label:`الحلقة ${episode}`},pos:0});return;
      }
      return transitionEpisode(s,episode);
    },
    /** موسم آخر من لوحة الحلقات (المضيف): الغرفة كلها تنتقل لأول حلقة فيه، والكل يختار سيرفره من جديد. */
    async changeWork({session,prefix,label}){
      const s=sessionOf(session),t=s.playArgs?.together,room=t?.session?.room;
      if(!room)throw new Error('الغرفة غير متاحة');
      if(room.status!=='live'||!room.canControl)throw new Error('المضيف يختار الموسم');
      if(!/^anime:\d+$/.test(String(prefix))||prefix===t.mediaPrefix)return;
      room.command('load',{media:{kind:'anime',key:`${prefix}#1`,label:String(label??'').slice(0,200)},pos:0});
    },
    async retryPlayback({session}){const s=sessionOf(session);return engine.switchSource({session,candidate:s.playArgs.candidate,position:s.progress.position??s.playArgs.position??0});},
    async switchSource({session,candidate,position}){const s=sessionOf(session),c=s.candidates.get(candidate);if(c&&!live(c))throw new Error('انتهت صلاحية الرابط؛ افتح السيرفرات من جديد');if(c&&s.routes.get(c.route)?.state==='FAILED')routeUpdate(s,{...s.routes.get(c.route),state:'READY',reason:null});return engine.play({...s.playArgs,candidate,position:position??s.progress.position??0});},
    presentRoom(args){emit('desktopRoomEntry',args);return true;},
    leavePlayerRoom({session}){const t=sessions.get(session)?.playArgs?.together;if(t?.hub?.session===t?.session)t?.hub?.leave?.();},
    roomHub({session}){const s=sessionOf(session);return s.playArgs?.roomHub??s.playArgs?.together?.hub??null;},
    openPlayerRoom({session}){
      const s=sessionOf(session),args=s.playArgs,hub=args?.roomHub??args?.together?.hub;
      if(!hub) {emit('desktopNotice',{session,message:'الغرفة غير متاحة لهذا التشغيل'});return false;}
      if(s.together){hub.openPanel();return true;}
      if(!s.nativeReady){emit('desktopNotice',{session,message:'انتظر بدء الفيديو أولًا قبل دعوة أصدقائك'});return false;}
      const isCinema=args.section==='cinema';
      const mediaPrefix=(isCinema?'cinema:':'anime:')+String(args.animeId);
      const episode=Number(args.episode??s.episode)||1;
      const media={kind:isCinema?'cinema':'anime',seriesRef:mediaPrefix,key:`${mediaPrefix}#${episode}`,
        title:args.title??'VANTARA',cover:args.poster??null,banner:args.banner??args.poster??null,logo:args.logo??null,...(isCinema?{format:args.subtitleIdentity?.kind??null}:{}),label:`${args.title??'VANTARA'} — ${isCinema&&args.subtitleIdentity?.kind==='movie'?'فيلم':'الحلقة '+episode}`,
        episode,...(isCinema&&args.subtitleIdentity?.season?{season:args.subtitleIdentity.season}:{})};
      hub.openInvite(media,{roomFirst:false,onStarted:joined=>{
        if(!current(s)||!s.nativeReady||!joined?.room)return;
        const together={hub,session:joined,mediaPrefix};
        s.playArgs={...s.playArgs,together};
        s.bindTogether(together,true);
        const room=joined.room;
        let started=false;
        const begin=()=>{
          if(started||!current(s)||s.together==null||room.status!=='live'||!room.isHost)return;
          if((room.info?.mode??joined.mode)!=='sync')return;
          if(room.timeline?.started){started=true;return;}
          started=true;
          room.command('play',{pos:Math.max(0,s.progress.position??args.position??0)});
        };
        const off=room.on('connection',begin);
        const offWelcome=room.on('welcome',begin);
        begin();
        const offState=room.on('state',()=>{if(room.timeline?.started){off();offWelcome();offState();}});
      }});
      return true;
    },
    isMoment({ session }) { return Boolean(sessions.get(session)?.moment); },
    get momentSupported() { return typeof bridge?.momentStill === 'function'; },
    async momentLoad({ id, session, candidate, start, end, frame = false, tune = null }) {
      const s = sessionOf(session), c = s.candidates.get(candidate);
      if (!c || !live(c)) throw new Error('المرشح غير متاح');
      s.moment = { id, start, end: frame ? start : end, position: start, state: 'loading' };
      s.playing = true; s.nativeReady = false; clearTimeout(s.prewarmTimer);
      s.playGeneration = (s.playGeneration ?? 0) + 1;
      try {
        const out = await bridge.startPlayback({ session: s.id, candidate: c, title: 'VANTARA', position: start, pause: true, clipEnd: Math.max(start, end), tune });
        if (!out?.started) throw new Error('لم يبدأ المشغل');
      } catch (error) { if (s.moment?.id === id) { s.moment = null; s.playing = false; } throw error; }
      return true;
    },
    momentPlace(rect) {
      const s = [...sessions.values()].find(x => x.moment?.id === rect?.id);
      if (!s || !bridge.playerViewport) return false;
      s.moment.rect = rect;
      const top = Math.max(0, rect.clipTop ?? 0), cut = top + Math.max(0, rect.clipBottom ?? 0);
      // نافذة أصلية لا تُقص من HTML: مشهد مقصوص الطرف يبقى صورته الثابتة
      const hidden = rect.hidden === true || cut > 1;
      const width = globalThis.innerWidth, height = globalThis.innerHeight;
      void Promise.resolve(bridge.playerViewport({ session: s.id, x: Math.max(0, rect.x), y: Math.max(0, rect.y), width: rect.width, height: rect.height, viewportWidth: width, viewportHeight: height, hidden })).catch(() => {});
      return true;
    },
    async momentPlay({ id, from = null }) {
      const s = [...sessions.values()].find(x => x.moment?.id === id);
      if (!s) return false;
      if (Number.isFinite(from)) await bridge.playbackCommand({ session: s.id, command: 'seek', value: from });
      s.moment.state = 'playing';
      await bridge.playbackCommand({ session: s.id, command: 'pause', value: false });
      if (s.moment) tellMoment(s, 'playing');
      return true;
    },
    async momentPause({ id }) { const s = [...sessions.values()].find(x => x.moment?.id === id); if (s) await bridge.playbackCommand({ session: s.id, command: 'pause', value: true }); return Boolean(s); },
    async momentStop({ id }) {
      const s = [...sessions.values()].find(x => x.moment?.id === id);
      if (!s) return false;
      s.moment = null; s.playing = false;
      await bridge.stopPlayback({ session: s.id });
      return true;
    },
    /** «أكمل الحلقة» بعد المقطع: الفيديو نفسه يكمل من حيث وقف. */
    async endClip({ session }) { const s = sessionOf(session); s.playArgs = { ...s.playArgs, clipStart: -1, clipEnd: -1 }; await bridge.playbackCommand({ session, command: 'moment', value: { end: null, full: true } }); await bridge.playbackCommand({ session, command: 'pause', value: false }); },
    playRequestedAt({session}){return sessions.get(session)?.playRequestedAt??null;},
    setVideoOffset({session,ms}) {
      const s=sessionOf(session);
      if(!s.together)throw new Error('توقيت الفيديو متاح فقط أثناء المشاهدة مع الأصدقاء');
      if(!s.together.setVideoOffset(ms))throw new Error('قيمة توقيت الفيديو غير صالحة');
      return {videoOffsetMs:s.together.getVideoOffset()};
    },
    async play(args) {
      const s = sessionOf(args.session), c = s.candidates.get(args.candidate);
      if(c&&!live(c))throw new Error('انتهت صلاحية الرابط؛ افتح السيرفرات من جديد');
      if (!c || s.routes.get(c.route)?.state !== 'READY') throw new Error('المرشح غير متاح؛ اختر السيرفر من جديد');
      if(s.moment&&args.fromMoment===s.moment.id)return growMoment(s,c,args);
      const previousOffset=s.context?.episode===(args.episode??s.episode)?s.together?.getVideoOffset()??0:0;
      // ما اختاره من داخل المشغّل صار في ضبطه: الحلقة التالية والسيرفر الآخر يتبعانه
      if(args.tune)args={...args,tune:freshTune(args.tune)};
      s.playArgs={...args};
      // لحظة طلب التشغيل (الضغط في الورقة): تشخيص البدء يقيس منها لا من فتح الخدمة
      s.playRequestedAt=Date.now();
      s.subtitleController?.abort(); s.subtitleController = new AbortController();
      const generation = s.playGeneration = (s.playGeneration ?? 0) + 1;
      s.context = { animeId: args.animeId, episode: args.episode ?? s.episode, code: c.code };
      s.ignorePreviousClose = s.playing;
      s.playing = true;s.nativeReady=false;s.resumeAfterDetach=false;
      try {
        s.together?.close();s.together=null;
        s.bindTogether=(together,keepPlayingWhileRoomStarts=false)=>{
          if(!together?.session?.room)return false;
          let coordinator;
          coordinator=createDesktopTogetherPlayer({together,keepPlayingWhileRoomStarts,initialVideoOffsetMs:previousOffset,bridge,session:s.id,episode:()=>s.context.episode??s.episode,source:()=>c.sourceName,server:()=>serverKeyOf(c),
            onLobby:lobby=>emit('desktopTogether',{session:s.id,...lobby,media:together.session.media}),message:message=>emit('desktopNotice',{session:s.id,message}),
            onDetach:()=>{
              if(s.together!==coordinator)return;
              if(!s.nativeReady||!together.session.room.timeline?.started){s.resumeAfterDetach=true;if(s.nativeReady){s.resumeAfterDetach=false;void bridge.playbackCommand({session:s.id,command:'pause',value:false}).catch(()=>{});}}
              s.transitionGeneration=(s.transitionGeneration??0)+1;
              // Room teardown must NEVER cancel or navigate an already-playing video.
              // Only cancel a pending next-episode handoff whose result is now obsolete.
              if(s.episodeTransitioning){
                s.prepareGeneration=(s.prepareGeneration??0)+1;
                s.controller.abort();s.controller=new AbortController();s.running=0;s.done=true;
                s.episodeTransitioning=false;
              }
              s.together=null;
              emit('desktopTogether',{session:s.id,closed:true});
            },
            onEpisode:n=>{void transitionEpisode(s,n).catch(()=>{});}});
          s.together=coordinator;
          if(s.nativeReady){
            if((together.session.room.info?.mode??together.session.mode)==='sync')void bridge.playbackCommand({session:s.id,command:'rate',value:1}).catch(()=>{});
            coordinator.progressEvent({session:s.id,type:'playback/progress',position:s.progress.position??args.position??0,duration:s.progress.duration,paused:false,buffering:false});
            coordinator.ready();
          }
          return true;
        };
        if(args.together?.session?.room)s.bindTogether(args.together);
        const synced=args.together?.session?.room&&(args.together.session.room.info?.mode??args.together.session.mode)==='sync';
        s.starting = generation;
        const out = await bridge.startPlayback({ session: s.id, candidate: c, title: args.title ?? 'VANTARA', position: args.position ?? 0,tune:args.tune??null,ownerId:args.usageUserId??args.presenceUserId??'guest',...(synced?{pause:true}:{}) });
        if (s.starting === generation) s.starting = null;
        if (!out?.started) throw new Error('لم يبدأ المشغل');
        if (!current(s) || generation !== s.playGeneration) throw new Error('انتهى تشغيل الجلسة');
        s.ignorePreviousClose = false;s.recoverableError=false;
        void startSubtitles(s, c, args.subtitleIdentity, generation);
        return out;
      } catch (error) {
        if (s.starting === generation) s.starting = null;
        if (current(s) && generation === s.playGeneration) {
          routeUpdate(s, {...s.routes.get(c.route),state:'FAILED',reason:error.message ?? 'تعذر تشغيل الفيديو'});
          const next = choices(s)[0] ?? (!s.done ? await awaitChoice(s,generation) : null);
          if (next) {
            emit('desktopNotice',{session:s.id,message:'تم التبديل إلى سيرفر آخر'});
            return engine.play({...args,candidate:next.id});
          }
        }
        if (current(s) && generation === s.playGeneration) { emit('playerError', { session: s.id, message: error.message ?? 'تعذر تشغيل الفيديو' });s.nativeReady=false;s.recoverableError=true; }
        throw error;
      }
    },
    async closeSession({ session }) { const s = sessions.get(session); if (s) await finish(s, { stop: true }); },
    // صندوق صادر كالـAPK (Outbox): الترشيح من المشغّل يُحفظ هنا ويُطلق «outbox»، وanime.js يسحبه إلى طابور
    // المزامنة (recommendation.send) الذي يعيد المحاولة وحده. لا شبكة من المشغّل نفسه.
    /** «اللحظة» من داخل المشغّل: مكان وزمن ونجوم وكلمة ولمن، لا ملف. العقد في lib/moment.js، والإرسال من anime/playback.js. */
    queueMoment({session,kind,startMs=0,endMs=0,stars=0,note='',toIds=[],conv=null}) {
      const s=sessionOf(session),a=s.playArgs??{},owner=a.presenceUserId??a.usageUserId;
      const targets=(Array.isArray(a.friends)?a.friends:[]).filter(f=>f?.userId);
      const people=(Array.isArray(toIds)?toIds:[]).filter(id=>targets.some(f=>f.kind!=='group'&&f.userId===id));
      const group=typeof conv==='string'&&targets.some(f=>f.kind==='group'&&f.userId===conv)?conv:null;
      if(!owner||!a.animeId||!['clip','frame','whole'].includes(kind)||!people.length&&!group)throw new Error('اختر لمن ترسلها');
      const start=Math.max(0,Math.round(Number(startMs)||0)),end=Math.max(start,Math.round(Number(endMs)||0));
      if(kind==='clip'&&end-start<1000)throw new Error('المقطع قصير جدًا');
      const movie=a.section==='cinema'&&!(Number(a.total)>1);
      const item={id:`win-${Date.now().toString(36)}-${Math.random().toString(36).slice(2,8)}`,type:kind==='whole'?'episode':'moment',kind,section:a.section==='cinema'?'cinema':'anime',animeId:String(a.animeId),title:a.title??'',poster:a.poster??null,
        episode:Number(s.context?.episode??s.episode??a.episode)||1,movie,startMs:start,endMs:end,stars:Math.max(0,Math.min(5,Math.round(Number(stars)||0))),note:String(note??'').trim().slice(0,490),toIds:people,conv:group,userId:String(owner)};
      const ready=()=>{outbox.push(item);emit('outbox',{});};
      if(kind==='whole'||!bridge.momentStill){ready();return true;}
      // الإطار الظاهر لحظة الإرسال يسافر مع الرسالة: صديقك يرى ما رأيته أنت. تعذّر التقاطه لا يمنع الإرسال
      const shot=Promise.race([framePicture(s),new Promise(done=>{setTimeout(done,2_500,null);})]).catch(()=>null).then(still=>{Object.assign(item,still);ready();}).finally(()=>capturing.delete(shot));
      capturing.add(shot);
      return true;
    },
    queueRecommendation({session,toId=null}) {
      const s=sessionOf(session),a=s.playArgs??{};
      const owner=a.presenceUserId??a.usageUserId;
      if(a.section==='cinema'||!a.animeId||!owner)throw new Error('الترشيح من المشغّل متاح للأنمي مع حسابك');
      const episode=Number(s.context?.episode??s.episode??a.episode)||1;
      outbox.push({id:`win-${Date.now().toString(36)}-${Math.random().toString(36).slice(2,8)}`,type:'episode',animeId:String(a.animeId),title:a.title??'أنمي',poster:a.poster??null,episode,toId:typeof toId==='string'&&toId?toId:null,userId:String(owner)});
      emit('outbox',{});
      return true;
    },
    async outbox({userId}={}) { await Promise.allSettled([...capturing]); const mine=outbox.filter(i=>!userId||i.userId===userId); for(const i of mine)outbox.splice(outbox.indexOf(i),1); return { items: mine }; },
    async unblock() {}, async crawl() {}, async stopCrawl() {},
    async verify() { return { ok: false, error: 'التحقق اليدوي لمصادر Android غير متاح على ويندوز' }; },
    async diagnose() { return { steps: [{ label: 'المصدر', state: 'warn', detail: 'افحص الإضافة من مدير الإضافات' }] }; },
    addListener(name, fn) { if (!listeners.has(name)) listeners.set(name, new Set()); listeners.get(name).add(fn); return { remove: async () => listeners.get(name)?.delete(fn) }; },
  };
  return engine;
}
