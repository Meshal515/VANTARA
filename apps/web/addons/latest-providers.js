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
      const raw = (chapters ?? []).map((c) => {
        const rawDate = Number(c?.dateUpload);
        const publishedAt = Number.isFinite(rawDate) && rawDate > 0
          ? Math.trunc(rawDate >= 1e9 && rawDate < 1e11 ? rawDate * 1000 : rawDate)
          : null;
        return { number: chapterNumberOf(c), season: null, ...(publishedAt != null ? { publishedAt } : {}) };
      }).filter((u) => Number.isFinite(u.number) && u.number >= 0); // غير المرقّم (-1) لا ينشئ حدثًا
      // إضافات Madara العربية ترجع dateUpload = now لكل الفصول عند فشل تحليل «منذ ...»:
      // إذا تكدّست 4+ فصول في نفس الدقيقة (≤ 60 ثانية) فالتواريخ وهمية فتُسقط بدل عرضها «قبل دقيقة»
      const dated = raw.filter((u) => typeof u.publishedAt === 'number');
      if (dated.length >= 4) {
        const times = dated.map((u) => u.publishedAt);
        if (Math.max(...times) - Math.min(...times) <= 60_000) {
          return raw.map(({ number, season }) => ({ number, season }));
        }
      }
      return raw;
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
        return eps.filter((e) => Number.isFinite(e?.number) && e.number >= 0 && !e.filler).map((e) => ({ number: e.number, season: Number.isInteger(ref?.requestedSeason) ? ref.requestedSeason : null, ...(e.date > 0 ? { publishedAt: e.date } : {}) }));
      },
    });
  }
  return out;
}
