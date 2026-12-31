/**
 * فهرس ثانٍ للبحث حين يرفض AniList (المالك، 31 ديسمبر 2026: «البحث خربان»، والسينما ردّت بأربع وعشرين نتيجة: الاتصال سليم والقائل
 * «تحقّق من الاتصال» مخطئ). حدّ AniList ثلاثون طلبًا في الدقيقة لكل عنوان، وعنوان الجوال مشترك. Kitsu خدمة أخرى بحد آخر، وتعرف رقم العمل
 * في AniList، فنتائجها هي البطاقات نفسها وتُفتح الصفحة نفسها.
 */
import { withDeadline } from './deadline.js';

const norm = (s) => String(s ?? '').toLowerCase().normalize('NFKD').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const FORMAT = { TV: 'TV', movie: 'MOVIE', OVA: 'OVA', ONA: 'ONA', special: 'SPECIAL', music: 'MUSIC' };
const COUNTRY = { manhwa: 'KR', manhua: 'CN' };
const STATUS = { current: 'RELEASING', finished: 'FINISHED', upcoming: 'NOT_YET_RELEASED', unreleased: 'NOT_YET_RELEASED', tba: 'NOT_YET_RELEASED' };

/** رد Kitsu بشكل وسائط AniList. بحثها يرد دائمًا بشيء ولو لا صلة له: يبقى ما في اسمه كلمات البحث كلها. */
export function fromKitsu(body, q) {
  const maps = new Map((body?.included ?? []).filter((x) => x?.type === 'mappings').map((x) => [x.id, x.attributes ?? {}])), words = norm(q).split(' ').filter(Boolean), out = [];
  for (const d of body?.data ?? []) {
    const a = d?.attributes ?? {}, t = a.titles ?? {}, anime = d?.type === 'anime', names = [a.canonicalTitle, ...Object.values(t), ...(a.abbreviatedTitles ?? [])].filter(Boolean);
    if (a.nsfw || a.ageRating === 'R18' || a.subtype === 'novel' || !names.some((n) => { const s = norm(n); return words.every((w) => s.includes(w)); })) continue;
    const id = Number((d.relationships?.mappings?.data ?? []).map((x) => maps.get(x.id)).find((m) => m?.externalSite === (anime ? 'anilist/anime' : 'anilist/manga'))?.externalId) || null;
    if (anime && !id) continue; // صفحة الأنمي تُفتح برقمه في AniList
    const cover = a.posterImage?.large ?? a.posterImage?.original ?? null;
    if (!cover) continue;
    out.push({
      id: id ?? -Number(d.id), type: anime ? 'ANIME' : 'MANGA', title: { english: t.en ?? t.en_us ?? null, romaji: t.en_jp ?? t.en_kr ?? t.en_cn ?? a.canonicalTitle ?? null, native: t.ja_jp ?? t.ko_kr ?? t.zh_cn ?? null },
      synonyms: a.abbreviatedTitles ?? [], coverImage: { extraLarge: a.posterImage?.original ?? cover, large: cover, color: null }, bannerImage: null, genres: [], isAdult: false,
      averageScore: Number.parseFloat(a.averageRating) || null, popularity: a.userCount ?? 0, seasonYear: Number(String(a.startDate ?? '').slice(0, 4)) || null, status: STATUS[a.status] ?? null,
      format: anime ? FORMAT[a.subtype] ?? 'TV' : 'MANGA', episodes: a.episodeCount ?? null, chapters: a.chapterCount ?? null, countryOfOrigin: COUNTRY[a.subtype] ?? 'JP',
    });
  }
  return out;
}

/** `{ a, m }` كصفحتي AniList. يرمي إن لم يرد أيهما. */
export async function searchSecond(q, { fetchImpl = (u, i) => globalThis.fetch(u, i), signal = null, timeoutMs = 9000 } = {}) {
  const ask = async (kind) => {
    const url = `https://kitsu.io/api/edge/${kind}?filter[text]=${encodeURIComponent(q)}&page[limit]=14&include=mappings&fields[mappings]=externalSite,externalId`;
    const res = await withDeadline((s) => fetchImpl(url, { signal: s, headers: { Accept: 'application/vnd.api+json' } }), timeoutMs, signal);
    if (!res?.ok) throw new Error(`kitsu_${res?.status}`);
    return { media: fromKitsu(await res.json(), q) };
  };
  const [a, m] = await Promise.allSettled([ask('anime'), ask('manga')]);
  if (a.status === 'rejected' && m.status === 'rejected') throw a.reason;
  return { a: a.value ?? null, m: m.value ?? null };
}
