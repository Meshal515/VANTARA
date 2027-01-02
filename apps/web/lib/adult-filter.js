import { isRemovedKey } from './removed-works.js';
/**
 * محتوى الكبار لا يظهر في VANTARA أبدًا: هنتاي، سمت، بويز لاف/BL، غيرلز لاف/GL، ياوي ويوري،
 * +18. شرط المالك: يُحذف لا يُغطّى. والإيتشي يبقى (قرار المالك).
 *
 * دليلان: **التصنيف** (من القائمة إن حملته، أو من صفحة العمل حين تُفتح؛ وما كشفته الصفحة
 * يُحفظ على الجهاز فيختفي العمل من كل القوائم وآخر التحديثات بعدها)، و**العنوان** للكلمات
 * التي لا تحتمل معنى آخر (Hentai، NSFW، +18…). «Yuri» في عنوان قد يكون اسم شخصية، فالتصنيف
 * وحده يحكم عليه.
 */

const fold = (s) => String(s ?? '').normalize('NFKC').toLowerCase().replace(/[’'`]/g, '').replace(/[_\-–—]+/g, ' ').replace(/\s+/g, ' ').trim();

/** تصنيفات تحجب العمل (مطابقة كاملة للوسم بعد التطبيع). */
const ADULT_GENRES = new Set([
  'hentai', 'smut', 'erotica', 'erotic', 'pornographic', 'porn', 'adult', 'adults only', '18+', '+18', 'r18', 'r 18', 'nsfw', 'mature 18+',
  'yaoi', 'yuri', 'shounen ai', 'shonen ai', 'shoujo ai', 'shojo ai', 'boys love', 'boy love', 'boys love (bl)', 'bl', 'girls love', 'girl love', 'gl',
  'lolicon', 'shotacon', 'sexual violence', 'sexual content', 'uncensored',
  'nudity', 'nude', 'full nudity', 'explicit', 'explicit sex', 'sex', 'عري', 'تعري', 'عاري',
  'هنتاي', 'ياوي', 'يوري', 'شونين اي', 'شونين أي', 'شوجو اي', 'شوجو أي', 'بويز لاف', 'جيرلز لاف',
  'للكبار', 'للبالغين', 'بالغين', 'كبار', 'إباحي', 'اباحي', 'جنسي', 'محتوى جنسي', 'منحرف', '+١٨', '١٨+',
]);

/** كلمات في العنوان لا تحتمل إلا محتوى الكبار. */
const ADULT_TITLE = /(?:^|[^\p{L}\p{N}])(?:hentai|nsfw|r[\s-]?18|18\s?\+|\+\s?18|uncensored|smut|yaoi|pornhwa|manhwa[\s._-]?18|boys[\s._-]?love|girls[\s._-]?love|هنتاي|ياوي|للكبار)(?=$|[^\p{L}\p{N}])/iu;

const tags = (genre) =>
  (Array.isArray(genre) ? genre : String(genre ?? '').split(/[,،;|/·•]/))
    .map((g) => fold(typeof g === 'string' ? g : g?.name ?? ''))
    .filter(Boolean);

export const adultGenre = (genre) => tags(genre).some((t) => ADULT_GENRES.has(t));
/**
 * BL وGL في AniList وسوم بدرجة لا تصنيفات، فكانت تمر من كل قائمة وبحث منه وتُحكم «نظيفة» (من 235 عملًا مشهورًا، 2 يناير 2027: نحو 23). الحد من القياس:
 * ما فوق 60 هو موضوع العمل، و60 وأقل صداقة أو شخصية فيه (Medalist 60، وNana 37).
 */
const LOVE_TAGS = new Set(["boys' love", "girls' love", 'yuri', 'yaoi']);
export const loveTagged = (media) => (media?.tags ?? []).some((t) => LOVE_TAGS.has(String(t?.name ?? '').toLowerCase()) && (t.rank ?? 100) > 60);
/** عمل من AniList لا يُعرض في أي مكان. كل سؤال له يطلب `isAdult genres tags{name rank}`. */
export const adultMedia = (media) => Boolean(media?.isAdult) || adultGenre(media?.genres) || loveTagged(media);
export const adultTitle = (title) => ADULT_TITLE.test(String(title ?? ''));
/**
 * مصدر متخصص في الإباحية (قرار المالك، 16 نوفمبر): يختفي كليًا، لا رسالة حجب. المصدر العام الذي فيه بعض هذه
 * الأعمال (موسوم NSFW في مستودعه مثل MangaDex) يبقى، وأعماله تُفلتر بـ[adultManga]. الحكم من اسم المصدر وحزمته ونطاقه.
 */
const ADULT_SOURCE = /(?:^|[^a-z0-9])(?:hentai|nhentai|porn|pornhwa|xxx|nsfw|smut|erotic|erotica|doujin|doujinshi|goon|gooner|yaoi|yuri|boys[\s._-]?love|girls[\s._-]?love|bl[\s._-]?(?:manhwa|manga|scans?)|gl[\s._-]?(?:manhwa|manga|scans?)|r[\s._-]?18|18\s?\+|\+\s?18|manhwa[\s._-]?18|manga[\s._-]?18|bato[\s._-]?18|hitomi|pururin|luscious|tsumino|8muses|myreadingmanga|manytoon|multporn|hiperdex|toonily|mangahentai|imhentai|koharu|anchira|manhwaclan|mangadistrict|omega[\s._-]?scans?|vyvymanga|هنتاي|للكبار|إباحي|اباحي)(?:$|[^a-z0-9])|(?:hentai|nhentai|pornhwa|multporn|hiperdex|toonily|manytoon|imhentai|manhwa18|manga18|myreadingmanga|luscious|tsumino|pururin)/iu;
/**
 * مصدر متخصص في BL أو GL يُحذف أيًا كان تصنيفه المعلن (قرار المالك، 2 يناير 2027). الكلمة كثيرًا ما تأتي مدموجة (YaoiScan، dokibl.com)، وبعضها
 * لا يفضحه اسمه فيُسمّى. `gl` رمز الجاليكية أيضًا: بعد `@` أو نقطة أو شرطة مائلة لغةٌ لا تصنيف (`…mangadex@gl`). والنمط نفسه في الجوال
 * (NativeSourcePolicy.LOVE_PATTERN)، ويحرس تطابقهما source-policy.test.js.
 */
const LOVE_SOURCE = /yaoi|yuri|fujoshi|danmei|baihe|(?:boys?|girls?)[\s._-]?love|shou?nen[\s._-]?ai|shou?jo[\s._-]?ai|lgbt|(?:^|[^a-z0-9@./])[bg]l(?:$|[^a-z0-9])|[a-z0-9]{3}[bg]l\.(?:com|net|org|xyz|fun|me|io|site|online|co)(?:$|[^a-z0-9])|dynasty[\s._-]?scans|lily[\s._-]?manga|platinum[\s._-]?lily|rose[\s._-]?squad|slash[\s._-]?lib|ariverse|lavibitwindroom|بويز لاف|جيرلز لاف|ياوي|يوري/iu;
const hostOfUrl = (v) => {
  if (typeof v !== 'string' || !v.trim()) return null;
  try { return new URL(/^https?:/i.test(v) ? v : `https://${v}`).hostname.toLowerCase(); } catch { return v; }
};
export const adultSource = (source) => {
  if (!source) return false;
  const warn = String(source.warning ?? '').toUpperCase();
  if (warn === 'NSFW' || warn === 'ADULT' || warn === 'BLOCKED') return true;
  const rating = String(source.rating ?? source.contentRating ?? '').toLowerCase();
  if (rating === 'nsfw' || rating === 'adult' || rating === 'pornographic' || rating === 'erotica' || rating === '18+') return true;
  const fields = [
    source.name,
    source.label,
    source.pkg,
    source.packageName,
    source.id,
    source.domain,
    source.baseUrl,
    source.homepage,
    source.url,
    hostOfUrl(source.domain ?? source.baseUrl ?? source.homepage ?? source.url),
  ];
  return fields.some((v) => typeof v === 'string' && (ADULT_SOURCE.test(v) || LOVE_SOURCE.test(v)));
};

/**
 * الإيتشي في **المانجا** (قرار المالك، 22 نوفمبر؛ والأنمي حكمه العري لا الإيتشي: nudity-gate.js): لا يظهر في الرئيسية ولا «آخر التحديثات» ولا الأقسام أبدًا، ويُسمح به في البحث المقصود
 * وحده بشرط نظافة بقية تصنيفاته. الإيتشي مع ما يوحي بوساخة (حريم، خيانة، محارم…) محتوى للكبار لا يظهر في أي مكان.
 */
const ECCHI = new Set(['ecchi', 'إيتشي', 'ايتشي', 'إتشي', 'اتشي', 'ايچي', 'suggestive', 'content rating: suggestive', 'fan service', 'fanservice']);
const ECCHI_COMPANIONS = new Set([
  'harem', 'reverse harem', 'ntr', 'netorare', 'netori', 'cheating', 'infidelity', 'adultery', 'incest', 'milf', 'mature', 'sexual',
  'sex toys', 'prostitution', 'nudity', 'smut', 'hentai', 'erotica', 'erotic', 'pornographic', 'content rating: erotica', 'content rating: pornographic',
  'حريم', 'هاريم', 'خيانة', 'خيانة زوجية', 'محارم', 'ناضج', 'ناضجة',
]);
export const ecchiGenre = (genre) => tags(genre).some((t) => ECCHI.has(t));
/**
 * إيتشي في AniList، أو غلافه ورسمه كذلك ولو سمّاه «كوميديا» («My Favorite VTuber is Scary IRL… غلافه وسخ»، المالك، 2 يناير 2027): وسم الجسد قوي وليس في
 * العمل غير الرومانسية والكوميديا. قيس على كل ما يحمل الوسم: يحجب نحو 24 عملًا أغلبها صغير، ويبقي Bleach وBakemonogatari.
 */
const STORY_GENRES = new Set(['action', 'adventure', 'sports', 'thriller', 'horror', 'mystery']);
/**
 * أعمال فُحصت بالعين (أشهر 674 عملًا، 2 يناير 2027) ولا وسم يكشفها: My Girlfriend Returned as a Dragon، Waiting in the Wheat Field، Isekai Renai Manual،
 * Chou Nankan Dungeon de 10-man nen، Gouman Datta Joou-sama، My Meddler in Love، Firefly Wedding، Onani Master Kurosawa. بأرقام AniList.
 */
const REVIEWED = new Set([217515, 214900, 186898, 179116, 187656, 202383, 159142, 38967,
  // ما يحجبه وسم الجسد (suggestiveMedia)، بأرقامه: قائمة محفوظة أو مدمجة بلا وسوم لا يُحكم عليها إلا بالرقم (بلاغ المالك: «موجودة في التوب 8 حتى في آخر نسخة»)
  166929, 86303, 118585, 150890, 128260, 156130, 125943, 141658, 41566, 95332, 137045, 99773, 107349, 106989, 96176, 148390, 161371, 154332, 120410, 139633, 125503, 123547, 102149, 167718,
  112275]); // Heaven Official's Blessing: BL كان في القائمة المدمجة
/** هل رقم AniList هذا من المحجوب؟ لما حُفظ بلا وسومه. */
export const reviewedOut = (id) => REVIEWED.has(Number(id));
/**
 * رقم قواعد الحجب. يُكتب مع كل قائمة أعمال تُحفظ على الجهاز، وقائمة برقم آخر تُرمى وتُطلب من جديد: المحفوظ بلا وسوم، فقاعدة جديدة لا تصل إليه. يُرفع مع
 * كل تغيير في قواعد هذا الملف، وadult-rules.test.js يسقط إن نُسي.
 */
export const CLEAN_RULES = 2;
export const suggestiveMedia = (media) => reviewedOut(media?.id) || ecchiGenre(media?.genres)
  || ((media?.tags ?? []).some((t) => String(t?.name).toLowerCase() === 'large breasts' && (t.rank ?? 100) >= 50) && !(media.genres ?? []).some((g) => STORY_GENRES.has(String(g).toLowerCase())));
/** إيتشي مع تصنيف يوحي بوساخة: يُعامل كمحتوى للكبار. */
export const dirtyEcchiGenre = (genre) => { const t = tags(genre); return t.some((x) => ECCHI.has(x)) && t.some((x) => ECCHI_COMPANIONS.has(x)); };
/** تصنيف الكبار الصريح في MangaDex (`Content rating: Erotica` كما تكتبه الإضافة). */
const RATING_ADULT = /content rating:\s*(?:erotica|pornographic)/i;
const ratingAdult = (genre) => tags(genre).some((t) => RATING_ADULT.test(t));

/** نسخة عمل من مصدر (SManga): بتصنيفها أو بعنوانها. */
export const adultManga = (manga) => Boolean(manga) && (adultGenre(manga.genre ?? manga.genres) || ratingAdult(manga.genre ?? manga.genres)
  || dirtyEcchiGenre(manga.genre ?? manga.genres) || adultTitle(manga.title));
/** نسخة إيتشي (نظيفة البقية): للبحث المقصود وحده. */
export const ecchiManga = (manga) => Boolean(manga) && ecchiGenre(manga.genre ?? manga.genres);

// ───────── ما كشفته صفحات الأعمال: محفوظ على الجهاز بمفتاح العمل ─────────
const KEY = 'vantara.manga.adult.v1';
const blocked = (() => {
  try {
    return new Set(JSON.parse(globalThis.localStorage?.getItem(KEY) ?? '[]'));
  } catch {
    return new Set();
  }
})();
export const isBlockedKey = (key) => Boolean(key) && (blocked.has(String(key).replace(/^ext:/, '')) || isHiddenKey(key));
export function blockKey(key) {
  const k = String(key ?? '').replace(/^ext:/, '');
  if (!k || blocked.has(k)) return;
  blocked.add(k);
  try {
    globalThis.localStorage?.setItem(KEY, JSON.stringify([...blocked].slice(-5000)));
  } catch {
    // تخزين ممتلئ: الحجب للجلسة يكفي
  }
}

// ───────── أعمال حذفها صاحب الحساب بنفسه («حذف العمل»)، وأرشيفها لإعادتها ─────────
let currentUser = () => null;
let hiddenFor = null;
const hiddenKey = () => {
  const id = currentUser();
  return `vantara.works.hidden.v1.${id ? `user.${encodeURIComponent(id)}` : 'guest'}`;
};
let hiddenCache = null;
const hiddenMap = () => {
  if (hiddenFor !== hiddenKey()) { hiddenFor = hiddenKey(); hiddenCache = null; }
  if (hiddenCache) return hiddenCache;
  try {
    hiddenCache = JSON.parse(globalThis.localStorage?.getItem(hiddenKey()) ?? '{}') ?? {};
  } catch {
    hiddenCache = {};
  }
  return hiddenCache;
};
const saveHidden = () => {
  try {
    globalThis.localStorage?.setItem(hiddenKey(), JSON.stringify(hiddenMap()));
  } catch {
    // تخزين ممتلئ: الحذف للجلسة يكفي
  }
};
const norm = (k) => String(k ?? '').replace(/^ext:/, '');
/** الأرشيف خاص بكل حساب على الجهاز: `userOf()` يرجع الحساب الحالي. */
export function setHiddenUser(userOf) {
  currentUser = typeof userOf === 'function' ? userOf : () => userOf;
}
// المحذوف من التطبيق كله (المالك) مخفي كأي عمل محذوف، في كل قائمة وبحث يمر من هنا
export const isHiddenKey = (key) => Boolean(key) && (isRemovedKey(key) || Object.values(hiddenMap()).some((h) => h.keys?.includes(norm(key))));
/** يخفي العمل من كل القوائم والبحث وآخر التحديثات. */
export function hideWork({ id, keys = [], title = '', cover = null }) {
  const all = [...new Set([id, ...keys].filter(Boolean).map(norm))];
  if (!all.length) return;
  hiddenMap()[all[0]] = { keys: all, title, cover, at: Date.now() };
  saveHidden();
}
export function restoreWork(id) {
  delete hiddenMap()[id];
  saveHidden();
}
/** [{id, title, cover, at}] الأحدث أولًا. */
export const hiddenWorks = () => Object.entries(hiddenMap()).map(([id, h]) => ({ id, ...h })).sort((a, b) => (b.at ?? 0) - (a.at ?? 0));
