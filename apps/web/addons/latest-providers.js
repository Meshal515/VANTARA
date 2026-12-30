/**
 * محوّلات «الأحدث» لكل محرك (خطة 27 نوفمبر، المرحلة 4). عقد واحد لكل مصدر مثبت ومفعّل، بلا أسماء مواقع:
 *
 *   { key, family, section, lang, name, host,
 *     latest(page)  → { items: [{ ref, title, cover, url }], hasNext }   // طلب واحد لصفحة «الأحدث»
 *     units(ref)    → [{ number, season, publishedAt? }] }               // يُنادى فقط بعد أن يقول حدث «نزل»
 *
 * - Mihon: `ExtensionEngine.latest` (أندرويد) و`latest` في Suwayomi (ويندوز) عبر `lib/extension-engine.js`.
 * - Aniyomi وCloudStream: `AnimeEngine.page` بقسم يختاره المصدر نفسه: `latest` إن أعلنه، وإلا قسم يعلن اسمه أنه
 *   الأحدث (آخر/أحدث/جديد/Latest/Recent/New)، وإلا القسم الأول من صفحته الرئيسية.
 * - VANTARA ADD-ON مستقبلًا يكفيه هذا العقد، ويعطي `units` مباشرة في عناصر `latest` فلا طلب ثانٍ.
 *
 * لا يطلب شيئًا بنفسه عند الإنشاء: الطلب الوحيد الدوري هو `latest(1)`، و`units` للانتشار بعد الكشف فقط.
 */
import { chapterNumberOf } from '../lib/catalog.js';
import { isBlockedSource, isLatestSafeSource } from '../lib/source-policy.js';

const LATEST_NAME = /(?:\blatest\b|\brecent|\bnew\b|\bupdated?\b|آخر|اخر|أحدث|احدث|جديد|الحلقات الجديدة|المضاف حديث)/i;
const hostOf = (v) => { try { return new URL(/^https?:/i.test(String(v)) ? String(v) : `https://${v}`).hostname.toLowerCase(); } catch { return null; } };
const sectionOf = (content) => (content === 'manga' ? 'manga' : content === 'cinema' ? 'cinema' : 'anime');

/** يختار قسم «الأحدث» من أقسام المصدر كما يعلنها هو. */
export function pickLatestSection(sections = []) {
  if (!Array.isArray(sections) || !sections.length) return null;
  return sections.find((s) => s?.key === 'latest')?.key
    ?? sections.find((s) => typeof s?.name === 'string' && LATEST_NAME.test(s.name))?.key
    ?? sections.find((s) => String(s?.key).startsWith('section:'))?.key
    ?? null;
}

/**
 * مصادر لا تدعم قسم «الأحدث» أصلًا (فحص Neon لـ64 مصدرًا عربيًا SAFE): تُستبعد من نظام التحديثات وحده،
 * وتبقى متاحة بالكامل للتصفح والبحث وصفحة العمل.
 */
const NON_LATEST_SOURCE_SLUGS = new Set([
  'alkhariqun',
  'duskoryvile',
  'eshadow',
  'eshadows',
]);

export function isNonLatestSource(source) {
  if (!source) return true;
  if (source.supportsLatest === false) return true;
  const hay = [source.id, source.pkg, source.label, source.name]
    .filter((v) => typeof v === 'string')
    .map((v) => v.toLowerCase().replace(/[^a-z0-9]+/g, ''));
  for (const slug of NON_LATEST_SOURCE_SLUGS) {
    if (hay.some((h) => h.includes(slug))) return true;
  }
  return false;
}

/** تاريخ إصدار من مصدر بالملي ثانية: ما كُتب بالثواني يُحوَّل، والغائب أو غير الصالح null. */
export function releaseTime(value) {
  const raw = Number(value);
  return Number.isFinite(raw) && raw > 0 ? Math.trunc(raw >= 1e9 && raw < 1e11 ? raw * 1000 : raw) : null;
}

/**
 * قاعدة واحدة لتواريخ فصول المانجا وحلقات الأنمي والسينما: إضافات ترجع «الآن» لكل الوحدات حين تفشل في قراءة
 * التاريخ. أربع وحدات فأكثر في الدقيقة نفسها = تواريخ وهمية تُسقط، فلا يظهر القديم «قبل دقيقة».
 */
export function trustedDates(units) {
  const dated = units.filter((u) => typeof u.publishedAt === 'number');
  if (dated.length < 4) return units;
  let min = Infinity, max = -Infinity;
  for (const u of dated) { min = Math.min(min, u.publishedAt); max = Math.max(max, u.publishedAt); }
  return max - min <= 60_000 ? units.map(({ publishedAt: _dropped, ...u }) => u) : units;
}

/** محوّلات المانجا: كل مصدر SAFE (عربي أو إنجليزي) مثبت ومرئي يعلن «الأحدث»؛ MIXED وBLOCKED مستبعدان تمامًا. */
export function mangaProviders({ engine, sources }) {
  return (sources ?? []).filter((s) => {
    if (!s?.id || isNonLatestSource(s)) return false;
    // علم filler على الإضافات المدمجة القديمة فقط؛ مصادر المستخدم الإنجليزية SAFE تُقبل بالسياسة
    if (s.filler && !s.user) return false;
    if (isBlockedSource(s)) return false;
    if (s.warning != null || s.nsfw != null || s.user) return isLatestSafeSource(s);
    return true;
  }).map((s) => ({
    key: s.id,
    pkg: s.pkg ?? String(s.id).split('#')[0],
    family: 'manga',
    section: 'manga',
    lang: s.lang ?? null,
    name: s.label ?? s.name ?? s.id,
    iconUrl: s.iconUrl ?? s.icon ?? null,
    baseUrl: s.baseUrl ?? s.domain ?? null,
    supportsLatest: s.supportsLatest !== false,
    host: hostOf(s.domain ?? s.baseUrl),
    async latest(page = 1) {
      const out = await engine.latest(s.id, page);
      return {
        items: (out?.mangas ?? []).filter((m) => m?.url && m?.title).map((m) => ({ ref: m, title: m.title, cover: m.thumbnailUrl ?? m.thumbnail_url ?? m.cover ?? null, url: m.url })),
        hasNext: Boolean(out?.hasNextPage),
      };
    },
    async units(ref) {
      // fresh: ويندوز والويب يخزّنان قائمة الفصول 30 دقيقة؛ الكاشف يحتاج الحالية (الطلب لمرشح فعلي فقط)
      const chapters = typeof engine.chaptersSilent === 'function'
        ? await engine.chaptersSilent(s.id, ref, { fresh: true })
        : await engine.chapters(s.id, ref, { fresh: true });
      // غير المرقّم (-1) لا ينشئ حدثًا
      return trustedDates((chapters ?? []).map((c) => {
        const publishedAt = releaseTime(c?.dateUpload);
        return { number: chapterNumberOf(c), season: null, ...(publishedAt != null ? { publishedAt } : {}) };
      }).filter((u) => Number.isFinite(u.number) && u.number >= 0));
    },
  }));
}

/** محوّلات الأنمي والسينما (Aniyomi وCloudStream) عبر محرك الأنمي الأصلي. */
export async function animeProviders({ plugin }) {
  if (typeof plugin?.sources !== 'function' || typeof plugin?.page !== 'function') return [];
  const list = (await plugin.sources())?.sources ?? [];
  const out = [];
  for (const s of list) {
    if (!s?.id || s.enabled === false || s.loadError) continue;
    let listing = null;
    try { listing = pickLatestSection((await plugin.sections?.({ sourceId: s.id }))?.sections); } catch { /* مصدر بلا أقسام معلنة */ }
    if (!listing) continue;
    out.push({
      key: s.id, family: String(s.id).startsWith('addon|cs3|') ? 'cloudstream' : 'aniyomi', section: sectionOf(s.content), lang: s.lang ?? null, name: s.name ?? s.id, host: hostOf(s.domain), listing,
      async latest(page = 1) {
        const r = (await plugin.page({ sourceId: s.id, listing, page }))?.page;
        return { items: (r?.items ?? []).filter((a) => a?.url && a?.title).map((a) => ({ ref: a, title: a.title, cover: a.thumbnail ?? null, url: a.url })), hasNext: Boolean(r?.hasNext) };
      },
      async units(ref) {
        const eps = (await plugin.episodes({ anime: ref }))?.episodes ?? [];
        const season = Number.isInteger(ref?.requestedSeason) ? ref.requestedSeason : null;
        return trustedDates(eps.filter((e) => Number.isFinite(e?.number) && e.number >= 0 && !e.filler).map((e) => {
          const publishedAt = releaseTime(e.date);
          return { number: e.number, season, ...(publishedAt != null ? { publishedAt } : {}) };
        }));
      },
    });
  }
  return out;
}

const DAY_MS = 24 * 3600_000;
const ADULT_GENRE_RE = /^(?:hentai|erotica)$/i;

/**
 * مزوّد تحديثات الأنمي الرسمي في الوضع المحلي (بدون خادم VANTARA):
 * يقرأ جدول الحلقات المعروضة مؤخرًا مباشرة من AniList GraphQL ويمرّر الوحدات مباشرة بلا طلب ثانٍ.
 */
export function officialAnimeUpdatesProvider({ fetchImpl = globalThis.fetch, now = () => Date.now() } = {}) {
  return {
    key: 'anilist',
    family: 'official',
    section: 'anime',
    lang: 'all',
    name: 'AniList',
    host: 'graphql.anilist.co',
    supportsLatest: true,
    async latest(page = 1) {
      if (page > 1 || typeof fetchImpl !== 'function') return { items: [], hasNext: false };
      const t = now();
      const res = await fetchImpl('https://graphql.anilist.co', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({
          query: 'query ($from: Int, $to: Int) { Page(perPage: 50) { airingSchedules(airingAt_greater: $from, airingAt_lesser: $to, sort: TIME_DESC) { episode airingAt media { id title { english romaji } isAdult genres coverImage { large } } } } }',
          variables: { from: Math.floor((t - 7 * DAY_MS) / 1000), to: Math.floor(t / 1000) },
        }),
      });
      if (!res?.ok) throw new Error(`AniList HTTP ${res?.status ?? 0}`);
      const body = await res.json();
      const schedules = body?.data?.Page?.airingSchedules;
      if (!Array.isArray(schedules)) return { items: [], hasNext: false };
      const byMedia = new Map();
      for (const s of schedules) {
        const m = s?.media;
        if (!m?.id || m.isAdult || (Array.isArray(m.genres) && m.genres.some((g) => ADULT_GENRE_RE.test(String(g))))) continue;
        const airedMs = Number(s.airingAt) * 1000;
        if (!Number.isFinite(airedMs) || airedMs <= 0 || airedMs > t) continue;
        const ep = Number(s.episode);
        if (!Number.isFinite(ep) || ep <= 0) continue;
        const work = `anime:${m.id}`;
        const existing = byMedia.get(work);
        if (existing) {
          existing.ref.units.push({ number: ep, season: null, publishedAt: airedMs });
        } else {
          byMedia.set(work, {
            work,
            kind: 'episode',
            ref: { id: m.id, units: [{ number: ep, season: null, publishedAt: airedMs }] },
            title: m.title?.english || m.title?.romaji || String(m.id),
            cover: m.coverImage?.large ?? null,
            url: `https://anilist.co/anime/${m.id}`,
          });
        }
      }
      return { items: [...byMedia.values()], hasNext: false };
    },
    async units(ref) {
      return Array.isArray(ref?.units) ? ref.units : [];
    },
  };
}

const CINEMETA_ORIGIN = 'https://v3-cinemeta.strem.io';

/**
 * مزوّد تحديثات السينما الرسمي في الوضع المحلي (بدون خادم VANTARA):
 * يقرأ آخر الأفلام والمسلسلات مباشرة من Cinemeta (فشل أحد الكتالوجين لا يعطّل الآخر).
 */
export function officialCinemaUpdatesProvider({ fetchImpl = globalThis.fetch, now = () => Date.now() } = {}) {
  return {
    key: 'cinemeta',
    family: 'official',
    section: 'cinema',
    lang: 'all',
    name: 'Cinemeta',
    host: 'v3-cinemeta.strem.io',
    supportsLatest: true,
    async latest(page = 1) {
      if (page > 1 || typeof fetchImpl !== 'function') return { items: [], hasNext: false };
      const t = now();
      const [moviesRes, seriesRes] = await Promise.all([
        fetchImpl(`${CINEMETA_ORIGIN}/catalog/movie/lastVideos.json`).then((r) => (r?.ok ? r.json() : null)).catch(() => null),
        fetchImpl(`${CINEMETA_ORIGIN}/catalog/series/lastVideos.json`).then((r) => (r?.ok ? r.json() : null)).catch(() => null),
      ]);
      const items = [];
      const movies = Array.isArray(moviesRes?.metas) ? moviesRes.metas : [];
      for (const m of movies.slice(0, 20)) {
        const id = m?.id ?? m?.imdb_id;
        const released = m?.released ? Date.parse(m.released) : NaN;
        if (!id || !/^tt\d+$/.test(id) || !m.name || !Number.isFinite(released) || released > t) continue;
        items.push({
          work: `cinema:${id}`,
          kind: 'movie',
          ref: { kind: 'movie', id, released },
          title: m.name,
          cover: m.poster ?? null,
          url: `https://www.imdb.com/title/${id}`,
        });
      }
      const series = Array.isArray(seriesRes?.metas) ? seriesRes.metas : [];
      for (const s of series.slice(0, 12)) {
        const id = s?.id ?? s?.imdb_id;
        if (!id || !/^tt\d+$/.test(id) || !s.name) continue;
        items.push({
          work: `cinema:${id}`,
          kind: 'episode',
          ref: { kind: 'series', id },
          title: s.name,
          cover: s.poster ?? null,
          url: `https://www.imdb.com/title/${id}`,
        });
      }
      return { items, hasNext: false };
    },
    async units(ref) {
      const t = now();
      if (ref?.kind === 'movie') {
        return Number.isFinite(ref.released) && ref.released > 0 && ref.released <= t
          ? [{ number: 0, season: null, publishedAt: ref.released }]
          : [];
      }
      if (!ref?.id || typeof fetchImpl !== 'function') return [];
      const res = await fetchImpl(`${CINEMETA_ORIGIN}/meta/series/${ref.id}.json`);
      if (!res?.ok) throw new Error(`Cinemeta HTTP ${res?.status ?? 0}`);
      const data = await res.json();
      const videos = Array.isArray(data?.meta?.videos) ? data.meta.videos : [];
      return videos
        .map((v) => ({
          season: Number(v?.season),
          number: Number(v?.episode),
          publishedAt: Date.parse(v?.released ?? v?.firstAired ?? ''),
        }))
        .filter((v) => Number.isFinite(v.season) && v.season > 0 && Number.isFinite(v.number) && v.number > 0 && Number.isFinite(v.publishedAt) && v.publishedAt <= t && v.publishedAt >= t - 14 * DAY_MS)
        .sort((a, b) => b.publishedAt - a.publishedAt)
        .slice(0, 40);
    },
  };
}

