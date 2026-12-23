/**
 * مطابقة عمل Cinemeta (عنوان إنجليزي + سنة + موسم) بنسخه في المصادر العربية.
 *
 * عناوين المصادر محشوّة: «فيلم Inception 2010 مترجم اون لاين»، «مسلسل Dark
 * الموسم الثاني مترجم». نطابق الكلمات اللاتينية بعد حذف الحشو، ونقرأ السنة
 * والموسم، ونستبعد الفيلم إن طلبنا مسلسلًا والعكس.
 */

const ORDINALS = {
  الاول: 1, الأول: 1, الثاني: 2, الثالث: 3, الرابع: 4, الخامس: 5, السادس: 6, السابع: 7, الثامن: 8, التاسع: 9, العاشر: 10,
  'الحادي عشر': 11, 'الثاني عشر': 12, 'الثالث عشر': 13, 'الرابع عشر': 14, 'الخامس عشر': 15,
};
const NOISE = new Set([
  'the', 'a', 'an', 'and', 'of', 'hd', 'fhd', 'uhd', '4k', 'web', 'dl', 'webdl', 'webrip', 'bluray', 'brrip', 'hdrip', 'dvdrip',
  'online', 'watch', 'full', 'movie', 'film', 'series', 'tv', 'season', 'episode', 'part', 'complete', 'arabic', 'subbed', 'dubbed',
  '480p', '720p', '1080p', '2160p',
]);

const fold = (s) =>
  String(s ?? '')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/&/g, ' and ')
    .replace(/['’`]/g, '');

const ARABIC_NOISE = new Set([
  'فيلم', 'فلم', 'مسلسل', 'انمي', 'مترجم', 'مترجمه', 'مدبلج', 'مدبلجه', 'كامل', 'كامله',
  'اون', 'لاين', 'اونلاين', 'مشاهده', 'تحميل', 'بجوده', 'عاليه', 'الموسم', 'الحلقه', 'حلقه',
]);

const latinWords = (s) => {
  const raw = fold(s).replace(/[^a-z0-9]+/g, ' ').split(' ').filter(Boolean);
  const filtered = raw.filter((w) => !NOISE.has(w));
  return filtered.length ? filtered : raw;
};

const arabicWords = (s) => {
  const norm = String(s ?? '')
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
    .replace(/[أإآ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/[^\u0621-\u064A0-9]+/g, ' ')
    .trim();
  const raw = norm.split(/\s+/).filter(Boolean);
  const filtered = raw.filter((w) => !ARABIC_NOISE.has(w) && !/^(19|20)\d{2}$/.test(w));
  return filtered.length ? filtered : raw;
};

/** {season, year, kind} من عنوان المصدر. */
export function readTitle(title) {
  const t = String(title ?? '').replace(/[أإآ]/g, 'ا').replace(/ـ/g, '');
  let season = null;
  const num = t.match(/الموسم\s*(\d{1,2})/) ?? t.match(/season\s*(\d{1,2})/i) ?? t.match(/\bS(\d{1,2})(?:E\d+)?\b/i);
  if (num) season = Number(num[1]);
  else {
    // «الموسم لاول» (أكوام يكتبها بلا ألف) = «الموسم الاول»
    const after = t.match(/الموسم\s+((?:ال|ل)\S+(?:\s+عشر)?)/);
    if (after) season = ORDINALS[after[1]] ?? ORDINALS[`ا${after[1]}`] ?? null;
  }
  const maxYear = new Date().getFullYear() + 2;
  const isSaneYear = (y) => Number.isFinite(y) && y >= 1900 && y <= maxYear;
  // 1) سنة صريحة بين أقواس (2017) أو [2017]
  const parenYears = [...t.matchAll(/[\(\[]\s*((?:19|20)\d{2})\s*[\)\]]/g)].map((m) => Number(m[1])).filter(isSaneYear);
  let year = parenYears.length ? parenYears[parenYears.length - 1] : null;
  // 2) أو سنة إصدار في نهاية العنوان (أو متبوعة بوسوم الموسم/الحلقة/العرض مثل الموسم الاول/مترجم/مدبلج/HD) بعد عنوان غير فارغ
  if (year === null) {
    const cleanedTail = t
      .replace(/(?:\s+(?:مترجم|مدبلج|اون\s*لاين|كامل|كاملة|HD|4K|1080p|720p|BluRay|WEB-DL|WEBRip|HDRip|عربي))+$/gi, '')
      .replace(/\s+(?:الموسم\s+(?:\d{1,2}|(?:ال|ل)\S+(?:\s+عشر)?)|season\s*\d{1,2}|S\d{1,2}(?:E\d+)?)\s*$/gi, '')
      .replace(/(?:\s+(?:مترجم|مدبلج|اون\s*لاين|كامل|كاملة|HD|4K|1080p|720p|BluRay|WEB-DL|WEBRip|HDRip|عربي))+$/gi, '')
      .trim();
    const tail = cleanedTail.match(/^(.+?)\s+((?:19|20)\d{2})\s*$/);
    if (tail && tail[1].trim().length > 0 && isSaneYear(Number(tail[2]))) {
      year = Number(tail[2]);
    }
  }
  // «سلسلة أفلام X كاملة» صفحة تجميع لا عمل واحد
  if (/سلسلة\s+افلام|\bcollection\b/i.test(t)) return { season: null, year, kind: 'collection' };
  const kind = /(^|\s)فيلم(\s|$)/.test(t) ? 'movie' : /(^|\s)(مسلسل|الموسم|الحلقة)(\s|$)/.test(t) || season ? 'series' : null;
  return { season, year, kind };
}

/**
 * نوع النسخة من بنيتها لا من عنوانها: نوع صريح من الإضافة (movie/series/tv…)، أو مواسم/رقم موسم
 * (لا يكون للفيلم). null = لا دليل. بلاغ المالك (16 نوفمبر): عنوان بلا «فيلم/مسلسل» كان يُقبل للنوعين،
 * فتأخذ بطاقة فيلم صفحة مسلسل بنفس الاسم (أو العكس) وتشغّل حلقته الأولى على أنها الفيلم.
 */
export function copyKind(c) {
  const raw = String(c?.type ?? c?.kind ?? c?.contentType ?? '').toLowerCase();
  if (/^(movie|film|movies|animemovie|anime_movie)$/.test(raw)) return 'movie';
  if (/^(series|tv|tvseries|tv_series|show|tvshow|anime|ova|ona|asiandrama|asian_drama)$/.test(raw)) return 'series';
  if (c?.hasSeasons === true || Number(c?.seasonNumber) > 0) return 'series';
  return null;
}

/** ذيل الحلقة في عنوان المصدر («الحلقة الاولى 1»، «الحلقة 14 الرابعة عشر»): لا يدخل في الاسم. */
const EPISODE_TAIL = /(?:^|\s)(?:الحلقة|حلقة)(?:\s+[^A-Za-z\s]+)*\s*$/;

/** 0..1: تطابق الكلمات اللاتينية (أو العربية عند غياب اللاتينية) بلا السنة الزائدة ولا رقم الموسم ولا الحلقة. */
/**
 * `year`: سنة إصدار المطلوب إن عُرفت. سنة في اسمه غيرها جزء من الاسم («Blade Runner 2049» 2017، «Wonder Woman 1984» 2020)،
 * وسنة لم تأتِ بعد جزء من الاسم دائمًا. حذفها كان يساوي «Blade Runner 2049» بـ«Blade Runner».
 */
export function titleScore(wanted, sourceTitle, year = null) {
  const stripSeason = (words) => words.filter((w) => !/^s\d{1,2}(e\d+)?$/.test(w));
  const isYear = (w) => /^(19|20)\d{2}$/.test(w);
  const future = new Date().getFullYear() + 2;
  const named = new Set(latinWords(wanted).filter((w) => isYear(w) && (Number(w) > future || (year != null && Number(w) !== Number(year)))));
  const stripYear = (words) => words.filter((w) => !isYear(w) || named.has(w) || Number(w) > future);
  const cleanedSource = String(sourceTitle ?? '').replace(EPISODE_TAIL, ' ');
  const rawA = stripSeason(latinWords(wanted));
  const rawB = stripSeason(latinWords(cleanedSource));
  const hasLatinLettersA = rawA.some((w) => /[a-z]/i.test(w));
  const arabicA = arabicWords(wanted);
  const hasArabicLettersA = arabicA.some((w) => /[\u0621-\u064A]/.test(w));

  let a;
  let b;
  if (hasArabicLettersA && !hasLatinLettersA) {
    // عنوان عربي يحتوي أرقامًا فقط بلا حروف لاتينية (مثل «الفيل الأزرق 2»)
    a = arabicA;
    b = arabicWords(cleanedSource);
  } else if (hasArabicLettersA && hasLatinLettersA) {
    // عنوان مختلط عربي + لاتيني (مثل «ABC الفيل الأزرق»): يجب مطابقة الكلمات اللاتينية والعربية معًا
    // حتى لا يتطابق «ABC الفيل الأزرق» مع «ABC عنوان مختلف» بنسبة 100%.
    const arabicOnly = (words) => words.filter((w) => /[\u0621-\u064A]/.test(w));
    a = [...stripYear(rawA), ...arabicOnly(arabicA)];
    b = [...stripYear(rawB), ...arabicOnly(arabicWords(cleanedSource))];
  } else if (rawA.length) {
    const aNoYear = stripYear(rawA);
    // إذا كان العنوان كله رقم سنة (مثل 1917 أو 1899 أو 2012) نُبقيه ولا نُفرغ المصفوفة
    const yearOnlyTitle = aNoYear.length === 0;
    a = yearOnlyTitle ? rawA : aNoYear;
    if (yearOnlyTitle) {
      // نبقي السنة الأولى المطابقة للعنوان فقط ونسقط سنة الإصدار اللاحقة إن تكررت سنتان (مثل «1917 2019»)
      b = rawB.length > 1 && rawB.every((w) => /^(19|20)\d{2}$/.test(w)) ? [rawB[0]] : rawB;
    } else {
      b = stripYear(rawB);
    }
  } else {
    a = arabicA;
    b = arabicWords(cleanedSource);
  }
  if (!a.length || !b.length) return 0;
  if (a.join(' ') === b.join(' ')) return 1;
  // Multiset intersection: prevents duplicate tokens in wanted ("Echo Echo Echo") from inflating overlap.
  const bCounts = new Map();
  for (const w of b) bCounts.set(w, (bCounts.get(w) ?? 0) + 1);
  let common = 0;
  for (const w of a) {
    const left = bCounts.get(w) ?? 0;
    if (left > 0) {
      common += 1;
      bCounts.set(w, left - 1);
    }
  }
  // كل كلمات المطلوب موجودة وزيادة المصدر كلمة واحدة: غالبًا نفس العمل بلاحقة
  if (common === a.length && b.length - a.length <= 1) return 0.9;
  return common / Math.max(a.length, b.length);
}

/** أفضل تطابق بين أسماء العمل (اسمه وأسماؤه البديلة) وعنوان المصدر. */
export function namesScore(names, sourceTitle, year = null) {
  let best = 0;
  for (const n of names) if (n) best = Math.max(best, titleScore(n, sourceTitle, year));
  return best;
}

/**
 * حكمٌ على نسخة واحدة لعمل محدد الهوية، مع سبب الرفض (لتتبّع المطابقة).
 *
 * الاسم وحده ليس هوية: «Shameless» اسم لمسلسل 2011 الأمريكي، و2004 البريطاني،
 * و2017 الروسي، وفيلم 2012. فالنسخة تُقبل بالاسم ثم بما يحدد العمل نفسه:
 *   - النوع (فيلم/مسلسل)، والموسم المطلوب.
 *   - السنة إن كتبها المصدر: سنة الفيلم (±1)، أو سنة الموسم/مدة عرض المسلسل،
 *     ولا تُقبل سنة بداية عملٍ آخر بنفس الاسم (`namesakeYears`).
 *   - نسخة بلا سنة طابقت اسمًا يحمله أكثر من عمل (`sharedNames`) تُعطى للأشهر
 *     منها وحده (`primary`)، وغيره يحتاجها باسمه الخاص أو بسنته في العنوان.
 *
 * يرجع {ok, score, reason}: reason ∈ kind | collection | title | year |
 * year-unconfirmed | season | ambiguous | other-work.
 */
export function judgeCopy(c, criteria, minScore = 0.85) {
  const { title, aliases = [], year = null, type = 'movie', season = null } = criteria;
  const parsed = readTitle(c.title);
  const maxYear = new Date().getFullYear() + 2;
  const metaYear = Number(c?.year);
  const info = parsed.year != null || !Number.isFinite(metaYear) || metaYear < 1900 || metaYear > maxYear
    ? parsed
    : { ...parsed, year: metaYear };
  if (info.kind === 'collection') return { ok: false, score: 0, reason: 'collection' };
  if (info.kind && info.kind !== type) return { ok: false, score: 0, reason: 'kind' };
  // البنية دليل أقوى من غياب كلمة في العنوان: صفحة بمواسم ليست فيلمًا، وفيلم صريح ليس مسلسلًا
  const structural = copyKind(c);
  if (structural && structural !== type) return { ok: false, score: 0, reason: 'kind' };
  let score = namesScore([title, ...aliases], c.title, year);
  // المصدر أسقط الرقم من الاسم وكتب سنة إصدارنا نفسها («Wonder Woman 2020»): هو العمل
  if (score < minScore && year && info.year === year && namesScore([title, ...aliases], c.title) >= minScore) score = 0.99;
  // اسم ضعيف («Dune» من «Dune: Part One»): يُقبل فقط بنفس السنة مكتوبة في العنوان
  if (score < minScore && criteria.weakAliases?.length) {
    const weak = namesScore(criteria.weakAliases, c.title);
    if (weak >= minScore && year && info.year === year) score = Math.min(weak, 0.99);
  }
  if (score < minScore) return { ok: false, score, reason: 'title' };
  // عنوان المصدر هو اسم عملٍ آخر بعينه («Planet Dune» 2021 ليس «Dune» 2021)
  // (اسم يشاركنا فيه عمل آخر — «Dune» 1984 والاسم الضعيف لـ«Dune: Part One» — تحسمه السنة لا هذا)
  const own = [title, ...aliases, ...(criteria.weakAliases ?? [])];
  if (score < 1 && criteria.otherTitles?.some((t) => titleScore(t, c.title) === 1 && !own.some((n) => titleScore(n, t) === 1))) return { ok: false, score, reason: 'other-work' };
  const others = (criteria.namesakeYears ?? []).filter((y) => y !== year);
  if (type === 'movie') {
    if (year && info.year && Math.abs(info.year - year) > 1) return { ok: false, score, reason: 'year' };
    if (info.year && info.year !== year && others.includes(info.year)) return { ok: false, score, reason: 'year' };
    // فيلم بكلمة زائدة («Dune» مقابل «Dune Part Two») غالبًا جزء آخر: لا يُقبل إلا بنفس السنة تمامًا
    if (score < 1 && !(info.year && year && info.year === year)) return { ok: false, score, reason: 'year-unconfirmed' };
  } else {
    if (info.year && !seriesYearFits(info.year, criteria, others)) return { ok: false, score, reason: 'year' };
    // مسلسل بكلمة زائدة («Dark» مقابل «Dark Hearts»، «The Office» مقابل «The Office Movers») عملٌ آخر غالبًا:
    // لا يُقبل إلا بسنة مكتوبة تطابقه
    if (score < 1 && !info.year) return { ok: false, score, reason: 'year-unconfirmed' };
    if (season != null) {
      const s = info.season ?? (c.seasonNumber > 0 ? c.seasonNumber : null);
      if (s != null ? s !== season : !c.hasSeasons && season !== 1) return { ok: false, score, reason: 'season' };
    }
  }
  if (!info.year && criteria.primary === false && criteria.sharedNames?.length) {
    const own = [title, ...aliases].filter((n) => n && !criteria.sharedNames.includes(n));
    if (namesScore(own, c.title) < minScore) return { ok: false, score, reason: 'ambiguous' };
  }
  return { ok: true, score: score + (info.year && year && info.year === year ? 0.05 : 0), reason: null };
}

/** سنة مكتوبة في عنوان نسخة مسلسل: سنة الموسم المطلوب، أو ضمن مدة عرضه وليست بداية عملٍ آخر بنفس الاسم. */
function seriesYearFits(y, { year = null, endYear = null, season = null, seasonYears = {} }, others) {
  if (year && y === year) return true;
  // سنة الموسم من تواريخ الحلقات؛ تاريخ خارج مدة العرض بيانات خاطئة فيُهمل
  const sy = season != null ? seasonYears[season] : null;
  const sane = sy && (!year || (sy >= year - 1 && sy <= (endYear ?? sy) + 1));
  // إذا كانت السنة هي سنة بداية عمل آخر بنفس الاسم: لا تُقبل أبدًا عبر تقريب ±1 أو للموسم الأول؛
  // تُقبل فقط إذا طابقت بالضبط سنة عرض موسم لاحق (season > 1 && y === sy).
  if (others.includes(y)) {
    return Boolean(sane && season != null && season > 1 && y === sy);
  }
  if (sane && Math.abs(y - sy) <= 1) return true;
  if (!year) return true;
  return y >= year - 1 && y <= (endYear ?? new Date().getFullYear()) + 1;
}

/**
 * النسخ المطابقة من نتائج المحرك (أعمال مدموجة أو نسخ مسطّحة)، الأقوى أولًا.
 * `season`: للمسلسل؛ نسخة بلا رقم موسم تُقبل للموسم الأول فقط.
 */
export function pickCopies(works, criteria, minScore = 0.85) {
  return explainCopies(works, criteria, minScore).filter((x) => x.ok).sort((a, b) => b.score - a.score).map((x) => x.copy);
}

/** كل نسخة مع حكمها (المقبول والمرفوض وسببه)، بلا تكرار. */
export function explainCopies(works, criteria, minScore = 0.85) {
  const copies = works.flatMap((w) => w.copies ?? [w]);
  const seen = new Set();
  const out = [];
  for (const c of copies) {
    const key = `${c.sourceId}|${c.url}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ copy: c, ...judgeCopy(c, criteria, minScore) });
  }
  return out;
}

const SEASON_WORDS = ['', 'الاول', 'الثاني', 'الثالث', 'الرابع', 'الخامس', 'السادس', 'السابع', 'الثامن', 'التاسع', 'العاشر'];

/**
 * نصوص البحث في المصادر. للمسلسل «العنوان الموسم الاول» أولًا: بحث المصادر
 * بالاسم وحده يعيد غالبًا آخر المواسم فقط (Shameless: التاسع والعاشر). ثم
 * العنوان كما هو، ثم بلا علامات، ثم الأسماء البديلة بنفس الترتيب.
 */
export function queriesFor(title, { season = null, type = null, aliases = [] } = {}) {
  const out = [];
  const add = (t) => {
    const s = String(t ?? '').trim();
    if (!s) return;
    if (type === 'series' && season > 0) out.push(`${s} الموسم ${SEASON_WORDS[season] ?? season}`);
    out.push(s);
    const plain = s.replace(/[:–—-].*$/, '').replace(/[^\p{L}\p{N}\s]/gu, ' ').replace(/\s+/g, ' ').trim();
    if (plain) out.push(plain);
  };
  add(title);
  for (const a of aliases) add(a);
  return [...new Set(out)];
}
