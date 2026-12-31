/**
 * فن الغرفة: بنر الحلقة وشعار العمل وعنوان الحلقة لشاشة «مشاهدة معًا».
 *
 * ما تعرفه صفحة العمل يُرسل مع الدعوة (`banner`، `logo`، `episodeTitle`). ما ينقص
 * يُكمَّل هنا: الأنمي من ani.zip (AniList ← IMDb ← صورة الحلقة وعنوانها) والشعار من
 * metahub بمعرّف IMDb (نفس مصدر شعارات Stremio). كله مجاني ويسمح بالطلب من المتصفح.
 * لا شعار؟ الاسم الطبيعي يظهر بدلًا منه — لا تخمين.
 */
import { anilistFetch } from '../anilist.js';
import { officialArt } from '../official-art.js';
import { createShelf } from '../anilist-shelf.js';

/**
 * فن كل عمل وحلقاته في IndexedDB: عمل من ألف حلقة مئات الكيلوبايتات، و24 مثله كانت تأكل ربع التخزين الصغير فيمتلئ ولا يُحفظ
 * إعداد (المالك، 31 ديسمبر 2026). والسقف صار 300 عمل، فشعار العمل ولقطاته لا تُطلب من جديد مع كل فتح.
 */
const shelf = createShelf({ name: 'vantara-art-facts', max: 300 });

const CACHE_PREFIX = 'vantara.tgart.';
const TTL_MS = 3 * 24 * 60 * 60_000;

export const logoOfImdb = (imdb) => (/^tt\d+$/.test(imdb ?? '') ? `https://images.metahub.space/logo/medium/${imdb}/img` : null);

/** نوع العمل بكلمة: أنمي / مسلسل / فيلم / مانجا. */
export function mediaKind(media) {
  if (media?.kind === 'manga') return 'مانجا';
  if (media?.kind === 'anime') return 'أنمي';
  if (media?.format === 'movie' || (media?.kind === 'cinema' && media?.season == null && !(media?.episode > 0))) return 'فيلم';
  return 'مسلسل';
}

/** «الحلقة 5» أو «م2 · الحلقة 5» أو «فيلم». */
export function episodeLine(media, episode = media?.episode) {
  if (media?.kind === 'manga') return episode != null ? `الفصل ${episode}` : '';
  if (mediaKind(media) === 'فيلم') return 'فيلم';
  const n = Number(episode);
  if (!(n > 0)) return '';
  return media?.season ? `م${media.season} · الحلقة ${n}` : `الحلقة ${n}`;
}

function cached(key, now) {
  try {
    const raw = globalThis.localStorage?.getItem(CACHE_PREFIX + key);
    if (!raw) return null;
    const v = JSON.parse(raw);
    return now - v.at >= 0 && now - v.at < TTL_MS ? v.data : null;
  } catch { return null; }
}
/**
 * سقف كاش الصور (خلل الـAPK، 9 نوفمبر): كان مفتاح لكل أنمي بلا حد ولا إخلاء، ففتحة واحدة للرئيسية الموحدة
 * تكتب ~2.4MB، ومع الأيام يمتلئ localStorage (~5MB) فيفشل حفظ الإعدادات بصمت (الألوان والتوحيد).
 * الآن: حد أقصى لعدد الأعمال، والأقدم يُخلى أولًا، وامتلاء التخزين يُخلي الكاش كله بدل أن يزاحم الإعدادات.
 */
export const ART_CACHE_MAX = 24;
export function artCacheKeys(storage = globalThis.localStorage) {
  const out = [];
  try {
    for (let i = 0; i < (storage?.length ?? 0); i++) { const k = storage.key(i); if (k?.startsWith(CACHE_PREFIX)) out.push(k); }
  } catch { /* تخزين محجوب */ }
  return out;
}
/** يُخلي كاش الصور كله أو حتى يبقى `keep` مدخلًا (الأحدث). كاش يُعاد جلبه: لا بيانات للمستخدم تضيع. */
export function trimArtCache(keep = ART_CACHE_MAX, storage = globalThis.localStorage) {
  const keys = artCacheKeys(storage);
  if (keys.length <= keep) return 0;
  const aged = keys.map((k) => {
    let at = 0;
    try { at = JSON.parse(storage.getItem(k) ?? '{}')?.at ?? 0; } catch { at = 0; }
    return [k, at];
  }).sort((a, b) => a[1] - b[1]);
  const drop = aged.slice(0, keys.length - keep);
  for (const [k] of drop) { try { storage.removeItem(k); } catch { /* */ } }
  return drop.length;
}
function remember(key, data, now) {
  if (shelf.open) { void shelf.put(key, JSON.stringify(data)).then((ok) => { if (ok) trimArtCache(0); else rememberSmall(key, data, now); }); return; }
  rememberSmall(key, data, now);
}
function rememberSmall(key, data, now) {
  const storage = globalThis.localStorage;
  const value = JSON.stringify({ at: now, data });
  try {
    storage?.setItem(CACHE_PREFIX + key, value);
    if (artCacheKeys(storage).length > ART_CACHE_MAX) trimArtCache(ART_CACHE_MAX, storage);
  } catch {
    // ممتلئ: الكاش لا يزاحم ما يحفظه المستخدم. نصفه يُخلى ثم محاولة واحدة، وإلا يبقى في الذاكرة فقط
    trimArtCache(Math.floor(ART_CACHE_MAX / 2), storage);
    try { storage?.setItem(CACHE_PREFIX + key, value); } catch { /* اختياري */ }
  }
}

/** مختصر ani.zip لعمل واحد: IMDb وصور الحلقات وعناوينها (بلا بقية الرد الكبير). */
const inflight = new Map();
export function aniZipArt(anilistId, { fetchImpl = globalThis.fetch, now = Date.now(), depth = 0, timeoutMs = 8000, signal, _budget = null } = {}) {
  const signals = [...new Set([signal, _budget?.signal].filter(Boolean))];
  if (signals.some(s => s.aborted)) return Promise.resolve(null);
  const key = `az4-${anilistId}`;
  const hit = cached(key, now);
  // محفوظ قبل القائمة، أو قبل أن يُعرف شعار TVDB لعمل بلا IMDb: هذا يُسأل عنه من جديد
  if (hit && (hit.imdb || 'clear' in hit)) return Promise.resolve({ ...hit, fanart: officialArt(hit.fanart) });
  // جلب من داخل جلب لا ينضم لمشترك: عملان كل منهما «بديل» للآخر (ALTERNATIVE) كانا ينتظران بعضهما حتى المهلة
  const slot = _budget ? Symbol(key) : key;
  let entry = inflight.get(slot);
  if (entry?.ctrl.signal.aborted) { inflight.delete(slot); entry = null; }
  if (!entry) {
    // Requests share results, but each consumer owns only its subscription.
    // A parent cancellation must not cancel an independent room/detail consumer.
    const ctrl = new AbortController();
    const deadline = _budget?.deadline ?? Date.now() + timeoutMs;
    const rawFetch = _budget?.fetchImpl ?? fetchImpl;
    // كل عمل مرة واحدة في شجرة الجلب: الدورة تنتهي بدل أن تدور
    const visited = _budget?.visited ?? new Set();
    visited.add(String(anilistId));
    const budget = { signal: ctrl.signal, deadline, fetchImpl: rawFetch, visited };
    entry = { ctrl, subscribers: new Set(), done: false, promise: null };
    const task = entry;
    const timer = setTimeout(() => ctrl.abort(), Math.max(0, deadline - Date.now()));
    let onAbort;
    const stopped = new Promise(resolve => {
      onAbort = () => resolve(null);
      ctrl.signal.addEventListener('abort', onAbort, { once: true });
    });
    const boundedFetch = (url, init = {}) => {
      if (ctrl.signal.aborted) throw new Error('art_cancelled');
      return rawFetch(url, { ...init, signal: ctrl.signal });
    };
    task.promise = Promise.race([
      aniZip(anilistId, boundedFetch, now, depth, budget), stopped,
    ]).finally(() => {
      task.done = true;
      if (inflight.get(slot) === task) inflight.delete(slot);
      clearTimeout(timer);
      ctrl.signal.removeEventListener('abort', onAbort);
      // Release speculative children. Their independent subscribers stay alive.
      ctrl.abort();
    });
    inflight.set(slot, task);
  }
  return new Promise((resolve, reject) => {
    const subscriber = {};
    entry.subscribers.add(subscriber);
    let finished = false;
    const complete = (accept, value) => {
      if (finished) return;
      finished = true;
      for (const s of signals) s.removeEventListener('abort', cancelled);
      entry.subscribers.delete(subscriber);
      if (!entry.done && !entry.subscribers.size) entry.ctrl.abort();
      accept(value);
    };
    const cancelled = () => complete(resolve, null);
    for (const s of signals) s.addEventListener('abort', cancelled, { once: true });
    entry.promise.then(value => complete(resolve, value), error => complete(reject, error));
  });
}
async function aniZip(anilistId, fetchImpl, now, depth, budget) {
  const key = `az4-${anilistId}`;
  if (shelf.open) {
    const kept = await shelf.get(key);
    if (kept && now - kept.at >= 0 && now - kept.at < TTL_MS) { const data = JSON.parse(kept.text); return { ...data, fanart: officialArt(data.fanart) }; }
  }
  const r = await fetchImpl(`https://api.ani.zip/mappings?anilist_id=${anilistId}`);
  const aniZipTransient = !r?.ok && (r?.status === 429 || (r?.status ?? 0) >= 500);
  // 404: عمل جديد لم يصل ani.zip بعد — يبقى له Cinemeta والسلسلة أدناه
  const d = r?.ok ? await r.json() : null;
  const episodes = {};
  for (const [n, e] of Object.entries(d?.episodes ?? {})) {
    if (!/^\d+$/.test(n)) continue;
    const title = e?.title?.ar ?? e?.title?.en ?? e?.title?.['x-jat'] ?? null;
    // وصف الحلقة وتاريخها ومدتها وتقييمها لورقة السيرفرات (server-sheet.js)
    const rating = Number.parseFloat(e?.rating);
    episodes[n] = {
      image: typeof e?.image === 'string' ? e.image : null,
      // ترقيم TVDB للحلقة (موسم/رقم): به تُطابق صورها عالية الدقة من metahub (anime-art.js)
      season: Number.isInteger(e?.seasonNumber) ? e.seasonNumber : null,
      number: Number.isInteger(e?.episodeNumber) ? e.episodeNumber : null,
      title,
      overview: typeof e?.overview === 'string' && e.overview.trim() ? e.overview.trim() : null,
      airDate: e?.airDate ?? e?.airdate ?? null,
      runtime: Number(e?.runtime ?? e?.length) || null,
      rating: Number.isFinite(rating) && rating > 0 ? rating : null,
    };
  }
  // خلفية TVDB الدعائية التي يرفقها ani.zip نفسه (حتى لعمل بلا IMDb). و«Clearlogo» هناك نوعان: شعار شفاف 800×310 في مسار
  // ‎`/clearlogo/`، وأيقونة مربعة بخلفية في `/icons/`. الأول وحده يُعتمد (30 عملًا رائجًا فُحصت، 31 ديسمبر 2026)
  const image = (type) => (Array.isArray(d?.images) ? d.images : []).find((i) => i?.coverType === type && /^https:\/\//.test(i?.url ?? ''))?.url ?? null;
  let imdb = /^tt\d+$/.test(d?.mappings?.imdb_id ?? '') ? d.mappings.imdb_id : null;
  let fanart = officialArt(image('Fanart'));
  const mark = image('Clearlogo');
  let clear = /^https:\/\/artworks\.thetvdb\.com\/.*\/clearlogo\//.test(mark ?? '') ? mark : null;
  // فشل عابر (429، 5xx، انقطاع) في ani.zip أو البحث عن IMDb لا يُحفظ 3 أيام: الفتح التالي يعيد المحاولة
  let settled = !aniZipTransient;
  if (!imdb) {
    // اسم العمل وسنته وعلاقاته من AniList (طلب واحد)، حتى لو لم يعرفه ani.zip
    const info = await anilistInfo(anilistId, fetchImpl, budget.signal, budget.fetchImpl === globalThis.fetch).catch(() => undefined);
    if (info === undefined) settled = false;
    // جديد بلا IMDb في ani.zip: Cinemeta (مصدر Stremio) يعرفه بالاسم والسنة.
    // موسم/جزء/فيلم تكميلي («Gachiakuta Season 2»): فن السلسلة نفسها من الجزء السابق أو
    // العمل الأم في علاقات AniList — ربط مؤكد بالسلسلة لا تخمين بالاسم.
    // الطريقان معًا لا بالتتابع؛ نتيجة Cinemeta تُقدَّم كما كانت
    const ups = !(depth < 4 && info) ? [] : info.ups.filter((id) => !budget.visited.has(String(id))).map((id) => aniZipArt(id, { fetchImpl, now, depth: depth + 1, _budget: budget }).catch(() => undefined));
    imdb = await imdbFromCinemeta(searchSpec(d, info), fetchImpl).catch(() => { settled = false; return null; });
    for (const up of imdb ? [] : ups) {
      const z = await up;
      if (z === undefined) settled = false;
      clear ??= z?.clear ?? null;
      if (!z?.imdb) continue;
      imdb = z.imdb;
      fanart ??= z.fanart ?? null;
      break;
    }
  }
  if (!d && !imdb) return null;
  const data = { imdb, fanart, clear, episodes };
  if (settled && !budget.signal.aborted) remember(key, data, now);
  return data;
}

/** اسم العمل وسنته ونوعه، وأجزاؤه الأعلى (العمل الأم ثم السابق) من AniList. */
async function anilistInfo(anilistId, fetchImpl, signal = null, shared = fetchImpl === globalThis.fetch) {
  // الطلب الحقيقي يمر من البوابة المشتركة (الاختبارات تمرّر fetchImpl خاصًا)
  const r = await (shared ? anilistFetch : fetchImpl)('https://graphql.anilist.co', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    ...(signal ? { signal } : {}),
    body: JSON.stringify({
      query: 'query($id:Int){Media(id:$id){title{english romaji} format seasonYear startDate{year} relations{edges{relationType node{id type}}}}}',
      variables: { id: Number(anilistId) },
    }),
  });
  // 429/5xx: عابر (undefined عند المستدعي)؛ 404 وما شابه: لا معلومات
  if (r?.status === 429 || r?.status >= 500) throw new Error(`anilist ${r.status}`);
  if (!r?.ok) return null;
  const m = (await r.json())?.data?.Media;
  if (!m) return null;
  const edges = m.relations?.edges ?? [];
  // ALTERNATIVE: نسخة أخرى من القصة نفسها (فيلم تجميعي لموسم مثلًا)
  const ups = ['PARENT', 'PREQUEL', 'ALTERNATIVE'].flatMap((t) => edges.filter((e) => e?.relationType === t && e?.node?.type === 'ANIME').map((e) => e.node.id));
  return { title: m.title ?? {}, format: m.format ?? null, year: m.startDate?.year ?? m.seasonYear ?? null, ups };
}

/** ما يُبحث به في Cinemeta: الأسماء (إنجليزي ثم روماجي) والسنة والنوع. */
const searchSpec = (d, info) => ({
  names: [...new Set([d?.titles?.en, info?.title?.english, d?.titles?.['x-jat'], info?.title?.romaji].filter((t) => typeof t === 'string' && t.trim()))],
  year: info?.year ?? (Number.parseInt(String(d?.episodes?.['1']?.airDate ?? d?.episodes?.['1']?.airdate ?? ''), 10) || null),
  movie: info?.format === 'MOVIE' || d?.episodeCount === 1,
});

const normTitle = (t) => String(t ?? '').toLowerCase().normalize('NFKD').replace(/[^\p{L}\p{N}]+/gu, '');

/**
 * IMDb العمل من بحث Cinemeta: اسم مطابق حرفًا (بعد التطبيع) وسنة العرض ±1.
 * لا تطابق صريح = لا شيء (لا أقرب نتيجة). الفيلم يُبحث في الأفلام أولًا.
 */
export async function imdbFromCinemeta({ names = [], year = null, movie = false } = {}, fetchImpl = globalThis.fetch) {
  const types = movie ? ['movie', 'series'] : ['series', 'movie'];
  // كل البحوث معًا لا واحدًا بعد الآخر (كانت حتى أربع رحلات متتالية قبل أن يظهر بنر عمل جديد)؛
  // الترتيب نفسه يحسم: الاسم الأول والنوع الأول أولًا
  const tries = names.flatMap((name) => types.map((type) => ({ name, type })));
  const found = await Promise.all(tries.map(async ({ name, type }) => {
    try {
      const r = await fetchImpl(`https://v3-cinemeta.strem.io/catalog/${type}/top/search=${encodeURIComponent(name)}.json`);
      if (!r?.ok) return null;
      const metas = (await r.json())?.metas ?? [];
      const exact = metas.filter((m) => /^tt\d+$/.test(m?.id ?? '') && normTitle(m.name) === normTitle(name));
      const fits = year ? exact.filter((m) => Math.abs((Number.parseInt(m.releaseInfo, 10) || 0) - year) <= 1) : exact.length === 1 ? exact : [];
      return fits[0]?.id ?? null;
    } catch {
      return null;
    }
  }));
  return found.find(Boolean) ?? null;
}

/**
 * @returns {Promise<{banner: string|null, logo: string|null, title: string, episodeTitle: string|null}>}
 */
export async function resolveArt(media, { fetchImpl = globalThis.fetch, now = Date.now() } = {}) {
  // تصميم الغرفة المعتمد (14 نوفمبر): الخلفية فن العمل نفسه بنسبة 16:9 (fanart)، وصورة الحلقة تنتقل لزر «البدء».
  // media.banner من صفحة العمل قد يكون صورة الحلقة (قديمًا) فيبقى احتياطًا للخلفية فقط.
  const art = {
    banner: media?.backdrop ?? null,
    episodeImage: media?.episodeImage ?? null,
    logo: media?.logo ?? null,
    title: media?.title ?? media?.label ?? '',
    episodeTitle: media?.episodeTitle ?? null,
  };
  try {
    const anilist = media?.kind === 'anime' ? Number(/^anime:(\d+)/.exec(media.seriesRef ?? '')?.[1]) : null;
    if (anilist > 0 && (!art.logo || !art.banner || !art.episodeImage || !art.episodeTitle)) {
      const z = await aniZipArt(anilist, { fetchImpl, now });
      const e = z?.episodes?.[String(media.episode)];
      art.logo ??= logoOfImdb(z?.imdb);
      art.banner ??= z?.fanart ?? null;
      art.episodeImage ??= e?.image ?? null;
      art.episodeTitle ??= e?.title ?? null;
    }
    if (!art.logo && media?.kind === 'cinema') art.logo = logoOfImdb(/(tt\d+)/.exec(media.seriesRef ?? '')?.[1]);
  } catch {
    // بلا شبكة: البنر والغلاف الذي جاء مع الدعوة يكفيان
  }
  art.banner ??= media?.banner ?? art.episodeImage ?? media?.cover ?? null;
  art.episodeImage ??= media?.banner ?? null;
  // تقييم الحلقة ومصدره ومدتها لبطاقة «البدء»: تُضاف حين تعرفها صفحة العمل فقط (لا تخمين)
  if (Number(media?.rating) > 0) { art.rating = Number(media.rating); if (media.ratingSource) art.ratingSource = String(media.ratingSource); }
  if (media?.duration) art.duration = String(media.duration);
  return art;
}
