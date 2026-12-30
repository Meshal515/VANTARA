/**
 * «الموجز»: ما نزل من مفضلتك منذ آخر مرة فتحته. يُحسب على الجهاز من مخزن آخر الإصدارات المحلي
 * (محرك 600 وما ينسخه الجهاز من الخيوط)، بلا خادم ولا إشعار. مكانه الشريط الجانبي لاحقًا؛ هنا المنطق وحده.
 *
 * مراجع العمل نفسه تختلف بين الطبقات، فتُوحَّد قبل المطابقة:
 *   المفضلة: `ext:<مفتاح>` للمانجا، `anime:<AniList>`، `cinema:tt…[:موسم]`.
 *   الأحداث: المحرك `ext:<عنوان>` و`al:<AniList>` و`tt…`، والمنسوخ من الخادم `anime:<id>` و`cinema:tt…`.
 */

export const DIGEST_WINDOW_MS = 14 * 86_400_000;
const SEEN_KEY = 'digest.seenAt';
const SECTIONS = ['manga', 'anime', 'cinema'];
const PAGE = 100;
const MAX_PAGES = 30;

/** مرجع المفضلة الموحّد لمفتاح حدث أو لمرجع مفضلة. */
export function digestRefOf(work) {
  const w = String(work ?? '').trim();
  if (/^al:\d+$/i.test(w)) return `anime:${w.slice(3)}`;
  if (/^tt\d+$/i.test(w)) return `cinema:${w.toLowerCase()}`;
  if (w.startsWith('cinema:')) return w.split(':').slice(0, 2).join(':');
  return w;
}

const unitOrder = (a, b) => (a.season ?? 0) - (b.season ?? 0) || (a.number ?? 0) - (b.number ?? 0);

/**
 * يجمع الجديد لكل عمل في المفضلة. «جديد» = عرفه الجهاز بعد `since` (أول رصد، لا تاريخ النشر:
 * فصل متأخر النشر عُرف الآن جديدٌ عليك)، وداخل نافذة الأيام الأخيرة فلا يغرق الموجز بتاريخ قديم.
 * @returns {Array<{ ref, title, cover, section, kind, season, from, to, count, latestAt }>}
 */
export function buildDigest({ favorites = [], events = [], since = 0, now = Date.now(), canonical = (ref) => ref } = {}) {
  const wanted = new Map();
  for (const f of favorites) {
    const ref = typeof f === 'string' ? f : f?.ref;
    const key = ref ? canonical(digestRefOf(ref)) : null;
    if (key) wanted.set(key, typeof f === 'string' ? { ref } : f);
  }
  const floor = now - DIGEST_WINDOW_MS;
  const byWork = new Map();
  for (const e of events) {
    if (!e?.work) continue;
    const seenAt = Number(e.firstSeenAt ?? e.at) || 0;
    if (seenAt <= since || (Number(e.at) || 0) < floor) continue;
    const key = canonical(digestRefOf(e.work));
    const fav = wanted.get(key);
    if (!fav) continue;
    let w = byWork.get(key);
    if (!w) {
      w = { ref: fav.ref ?? key, title: fav.title ?? e.title ?? null, cover: fav.cover ?? e.cover ?? null, section: e.section, kind: e.kind, units: new Map(), latestAt: 0 };
      byWork.set(key, w);
    }
    w.cover ??= e.cover ?? null;
    w.latestAt = Math.max(w.latestAt, seenAt);
    w.units.set(`${e.season ?? 0}:${e.number ?? ''}`, { season: e.season ?? null, number: e.number ?? null });
  }
  return [...byWork.values()]
    .map(({ units, ...w }) => {
      const list = [...units.values()].sort(unitOrder);
      const top = list.at(-1) ?? { season: null, number: null };
      // المدى داخل آخر موسم: «الموسم 2 · الحلقات 3–5» لا خلط بين المواسم
      const inSeason = list.filter((u) => (u.season ?? 0) === (top.season ?? 0));
      return { ...w, season: top.season, from: inSeason[0]?.number ?? null, to: top.number, count: list.length };
    })
    .sort((a, b) => b.latestAt - a.latestAt);
}

/** يقرأ أحداث النافذة من المخزن المحلي (كل الأقسام) ويبني الموجز منذ آخر فتح. */
export async function readDigest({ store, favorites, now = Date.now(), canonical, sections = SECTIONS, shown = () => true } = {}) {
  const since = Number(await store.getMeta(SEEN_KEY).catch(() => 0)) || 0;
  const floor = now - DIGEST_WINDOW_MS;
  const events = [];
  for (const section of sections) {
    let before = null;
    for (let page = 0; page < MAX_PAGES; page++) {
      const res = await store.timeline(section, { before, limit: PAGE }).catch(() => null);
      const list = res?.events ?? [];
      events.push(...list.filter(shown));
      if (!res?.next || !list.length || (Number(list.at(-1).at) || 0) < floor) break;
      before = res.next;
    }
  }
  return { since, items: buildDigest({ favorites, events, since, now, canonical }) };
}

/** فتح الموجز: ما عُرض صار مقروءًا. لا يرجع للخلف (جهاز بساعة متأخرة لا يعيد القديم). */
export async function markDigestSeen(store, at = Date.now()) {
  const prev = Number(await store.getMeta(SEEN_KEY).catch(() => 0)) || 0;
  if (at > prev) await store.setMeta(SEEN_KEY, at);
  return Math.max(at, prev);
}
