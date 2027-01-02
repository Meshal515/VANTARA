/**
 * الكتالوج الموحّد: خمسة مصادر تُقرأ كمكتبة واحدة.
 *
 * القارئ لا يختار مصدرًا ولا يعرف أنه موجود. يبحث مرة، فيُسأل الجميع معًا،
 * وما رجع يُجمَّع: العمل الواحد الذي تحمله ثلاثة مصادر يصير بطاقةً واحدة،
 * وفصوله اتحادُ ما عند الثلاثة. وهذا هو الكسب كله — مصدرٌ يقف عند الفصل
 * ١٢٠٠ وآخر يبلغ ١٣٠٠، والقارئ يرى ١٣٠٠ بلا أن يعرف من أين جاء أيّها.
 *
 * كل ما في هذا الملف دوالّ خالصة أو تأخذ ما تناديه حقنًا، فيُختبر بلا جهاز
 * ولا شبكة. ونداء المحرّك نفسه يسكن في الشاشات.
 */

// ───────────────────────── مطابقة العناوين ─────────────────────────

/** تشكيل وتطويل: زينةٌ إملائية تختلف بين المصادر ولا تغيّر العمل. */
const DIACRITICS = /[ً-ْٰـ]/g;

/**
 * توحيد الحروف التي تُكتب بأكثر من صورة.
 *
 * «الآلة» و«الالة»، و«نانومشين» و«نانومشين» — المصادر لا تتفق على الهمزة
 * ولا على التاء المربوطة، ومطابقةٌ حرفية تجعل العمل الواحد عملين.
 */
const LETTER_FOLD = new Map([
	['أ', 'ا'],
	['إ', 'ا'],
	['آ', 'ا'],
	['ٱ', 'ا'],
	['ة', 'ه'],
	['ى', 'ي'],
	['ؤ', 'و'],
	['ئ', 'ي'],
]);

/** أرقام عربية-هندية وفارسية إلى لاتينية، فـ«الفصل ٣٣٠» و«Chapter 330» رقمٌ واحد. */
function foldDigits(text) {
	return text
		.replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
		.replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06F0));
}

function fold(text) {
	return foldDigits(text.normalize('NFKC').toLowerCase())
		.replace(DIACRITICS, '')
		.replace(/[أإآٱةىؤئ]/gu, (c) => LETTER_FOLD.get(c) ?? c)
		.replace(/[^\p{L}\p{N}]+/gu, ' ')
		.trim();
}

/**
 * كلماتٌ يضيفها بعض المصادر إلى العنوان ولا تخصّ العمل.
 *
 * تُطوى بنفس دالة الطيّ التي تعالج العناوين، وإلا لم تطابق ما تريد حذفه —
 * «مترجمة» تصير «مترجمه» بعد الطيّ، ومجموعةٌ مكتوبة يدويًّا تفوتها.
 */
const NOISE = new Set(
	['manga', 'manhwa', 'manhua', 'webtoon', 'مانجا', 'مانهوا', 'مترجم', 'مترجمة', 'اون لاين']
		.flatMap((word) => fold(word).split(' '))
		.filter(Boolean),
);

/**
 * لغة النسخة بين قوسين: «One Piece (English)» و«One Piece (French)» عند بعض
 * المصادر هي One Piece نفسه، لا أعمال أخرى. تُحذف من مفتاح المطابقة وحده،
 * والعنوان المعروض لا يتغيّر. القوسان شرط: «English Teacher» عنوان لا لغة.
 */
const LANGUAGE_TAG =
	/[([【]\s*(?:english|eng|en|french|fr|français|francais|arabic|ar|spanish|español|espanol|portuguese|pt-br|indonesian|vietnamese|raw|عربي|العربية|عربية|انجليزي|إنجليزي|الإنجليزية|الانجليزية|فرنسي|الفرنسية)(?:\s+(?:version|ver|translation|نسخة|ترجمة))?\s*[)\]】]/giu;

const NAMED_ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“', ndash: '–', mdash: '—', hellip: '…' };

/**
 * عنوانٌ نُسخ من HTML كما هو: «Don&#039;t Breathe». يُفكّ قبل العرض وقبل المطابقة،
 * وإلا صار مفتاحه «don 039 t breathe» فانفصل عن العمل نفسه من مصدر آخر (بطاقة
 * مكررة بلا غلاف). مرتان تكفيان لما رُمّز مرتين («&amp;#039;»).
 */
export function decodeEntities(raw) {
	if (typeof raw !== 'string' || !raw.includes('&')) return raw;
	let text = raw;
	for (let i = 0; i < 2 && text.includes('&'); i++) {
		text = text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, code) => {
			if (code[0] !== '#') return NAMED_ENTITIES[code.toLowerCase()] ?? whole;
			const n = code[1] === 'x' || code[1] === 'X' ? parseInt(code.slice(2), 16) : Number(code.slice(1));
			return Number.isInteger(n) && n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : whole;
		});
	}
	return text;
}

/**
 * مفتاح مطابقة عملٍ عبر المصادر.
 *
 * وحدُّه معروف ومقصود: المطابقة على الحروف، فعملٌ يسمّيه مصدرٌ
 * `Solo Leveling` وآخر «سولو ليفلنج» يبقى عملين. نقلُ الأسماء بين
 * الأبجديتين تخمينٌ يدمج أعمالًا مختلفة أكثر مما يجمع المتشابهة، وخطؤه
 * يظهر للقارئ فصولًا من عملٍ آخر — وهذا أسوأ من بطاقتين.
 */
/**
 * وسم فريق الترجمة في أول العنوان أو آخره: «(WAN) Blue Lock»، «Hajime No Ippo
 * (BAKI)». أحرف لاتينية كبيرة قصيرة بين قوسين، في الطرف فقط — اسم الفريق لا العمل.
 */
const GROUP_TAG = /^\s*[([]\s*[A-Z]{2,6}\s*[)\]]\s*|\s*[([]\s*[A-Z]{2,6}\s*[)\]]\s*$/g;

/**
 * صيغ العنوان المكافئة التي يكتبها البشر والمواقع (بلاغ المالك 22 نوفمبر، «Spy x Family»): علامة الضرب «×» يكتبها موقع
 * «x» ويحذفها التطبيع، فكان «SPY×FAMILY» = «spy family» و«Spy x Family» = «spy x family»: لا يتطابقان، ولا يجد
 * المصدر العمل بسؤال «spy family». التطبيع نفسه لا يتغير (مفاتيح المكتبة والخادم مبنية عليه)؛ الصيغة الأخرى اسم بديل.
 */
export function titleForms(title) {
	if (typeof title !== 'string' || !title.trim()) return [];
	const withX = title.replace(/\s*[×✕✖⨯]\s*/g, ' x ').replace(/\s+/g, ' ').trim();
	return withX !== title.trim() ? [title, withX] : [title];
}

// الاسم نفسه يُسأل عنه مئات المرات في كل دمج (كل مصدر يرد، كل بطاقة، كل فهرس)، وتطبيعه سبع استبدالات: كان نصف وقت الدمج
const NORMAL_MAX = 12_000;
const normal = new Map();
/** ذاكرة محدودة لدالة صرف على نص: حين تمتلئ تُنسى نصفها الأقدم. */
function kept(memo, max, key, make) {
	const hit = memo.get(key);
	if (hit !== undefined) return hit;
	if (memo.size >= max) { let drop = max >> 1; for (const k of memo.keys()) { memo.delete(k); if (--drop <= 0) break; } }
	const value = make(key);
	memo.set(key, value);
	return value;
}
export function normalizeTitle(raw) {
	return typeof raw === 'string' ? kept(normal, NORMAL_MAX, raw, normalized) : '';
}
function normalized(raw) {
	const folded = fold(decodeEntities(raw).replace(LANGUAGE_TAG, ' ').replace(GROUP_TAG, ' '));
	const kept = folded
		.split(' ')
		.filter((word) => word && !NOISE.has(word))
		.join(' ');
	// عنوانٌ كله كلماتُ حشو يعود كما هو: مفتاحٌ فارغ يجمع كل هؤلاء في عمل واحد.
	return kept || folded;
}

/**
 * هل العنوانان لعمل واحد؟ أصرم من «يشبه»: دمجُ عملين مختلفين يخلط فصولهما، وهذا
 * أسوأ من نسخة لم تُدمج.
 *
 * نفس العنوان بعد التطبيع، أو نفسه بلا مسافات («one punch man» = «onepunch man»)،
 * أو كلماتٌ متطابقة ٨٠٪ فأكثر (Jaccard) في عنوانين من كلمتين فصاعدًا.
 * «Solo Leveling» و«Solo Leveling: Ragnarok» ليسا عملًا واحدًا (٦٧٪).
 */
// كلمات لا تميّز عملًا: «Wistoria’s Wand and Sword» عند مانجا ليك هو
// «WISTORIA: WAND AND SWORD» عند العاشق — الفرق ’s و«and» لا غير
const FILLER = new Set(['s', 'the', 'a', 'an', 'of', 'and', '&']);
// «S» في آخر العنوان وسم تتمة («Kurosaki-kun no Iinari ni Nante Naranai S»)، لا ملكية فقدت فاصلتها:
// الملكية تأتي قبل اسم («Wistoria’s Wand»)، فـ«s» الأخيرة كلمة مميِّزة
const meaningful = (normalized) => {
  const words = normalized.split(' ');
  return words.filter((w, i) => w && (!FILLER.has(w) || (w === 's' && i === words.length - 1 && i > 0)));
};

const SEQUEL_KEYWORD_RE = /\b(?:ragnarok|gaiden|spinoff|spin-off|side\s+story|after\s+story|next\s+generation|next\s+generations|shippuden|sequel|remake|zero|re|part|season|cour|act)\b|(?:الجزء|الموسم|قصة\s+جانبية|تكملة)/giu;
const EDITION_NUMBER_RE = /(?:^|[\s:\-–—(])(?:(?:part|season|s|vol|act|الجزء|الموسم)\s*)?(\d+|ii|iii|iv|v|vi)(?:$|[\s)\-–—:])/giu;

function editionMarkers(raw) {
  const s = foldDigits(String(raw ?? '').normalize('NFKC')).toLowerCase();
  const keywords = new Set((s.match(SEQUEL_KEYWORD_RE) ?? []).map((k) => k.replace(/\s+/g, ' ').trim()));
  const nums = new Set();
  for (const m of s.matchAll(EDITION_NUMBER_RE)) {
    const tok = (m[1] ?? '').trim();
    if (tok && tok !== '1') nums.add(tok);
  }
  return { keywords, nums };
}

function hasSequelOrEditionConflict(a, b) {
  const ma = editionMarkers(a);
  const mb = editionMarkers(b);
  if (ma.keywords.size !== mb.keywords.size) return true;
  for (const k of ma.keywords) if (!mb.keywords.has(k)) return true;
  if (ma.nums.size !== mb.nums.size) return true;
  for (const n of ma.nums) if (!mb.nums.has(n)) return true;
  return false;
}

export function titlesMatch(a, b) {
	const na = normalizeTitle(a);
	const nb = normalizeTitle(b);
	if (!na || !nb) return false;
	if (na === nb) return true;
	if (hasSequelOrEditionConflict(a, b)) return false;
	if (na.replace(/\s+/g, '') === nb.replace(/\s+/g, '')) return true;
	const wa = meaningful(na);
	const wb = meaningful(nb);
	if (wa.length && wa.join('') === wb.join('')) return true;
	const ta = new Set(wa);
	const tb = new Set(wb);
	if (Math.min(ta.size, tb.size) < 2) return false;
	let shared = 0;
	for (const t of ta) if (tb.has(t)) shared += 1;
	return shared / new Set([...ta, ...tb]).size >= 0.8;
}

// ───────────────────────── أرقام الفصول ─────────────────────────

/**
 * رقم الفصل من اسمه.
 *
 * أول عدد في النص: «Chapter 330 - القوات الخاصة» ← 330، و«1288.5» ←
 * 1288.5، و«الفصل ٣٣٠» ← 330 بعد طيّ الأرقام.
 */
// RD7: «أول عدد في الاسم» كان يقرأ «Vol.3 Ch.25» ← 3، و«Season 2 Chapter 15» ← 2، و«الموسم 2 الفصل 7» ← 2، فتتساوى
// فصول مختلفة برقم واحد ويُسقطها الدمج. الآن: الرقم بعد علامة الفصل أولًا (ch، chapter، الفصل، فصل، 第…話/章)، وإلا يُحذف
// المجلد والموسم والجزء برقمها ثم أول رقم يبقى. الكسور (10.5) مدعومة. تنفيذ مستقل على فكرة ChapterRecognition في Mihon.
const CHAPTER_MARK = /(?:\bch(?:apter|ap)?\.?|\bep(?:isode)?\.?|\bep\b|الفصل|فصل|الحلقة|第)\s*#?\s*(\d+(?:\.\d+)?)/iu;
const VOLUME_MARK = /(?:\bvol(?:ume)?\.?|\bv\.|\bseason|\bs(?=\d)|\bpart|المجلد|مجلد|الموسم|موسم|الجزء|جزء|第\s*\d+\s*[巻部季])\s*#?\s*\d+(?:\.\d+)?/giu;
/** القراءة القديمة (أول عدد في الاسم) كما كُتبت بها مفاتيح العلامات قبل RD7: لقراءة العلامات القديمة لا للعرض. */
export function legacyChapterNumber(name) {
	if (typeof name !== 'string') return -1;
	const match = foldDigits(name.normalize('NFKC')).match(/\d+(?:\.\d+)?/);
	return match ? Number(match[0]) : -1;
}
export function parseChapterNumber(name) {
	if (typeof name !== 'string') return -1;
	const text = foldDigits(name.normalize('NFKC'));
	const marked = text.match(CHAPTER_MARK);
	if (marked) return Number(marked[1]);
	const match = text.replace(VOLUME_MARK, ' ').match(/\d+(?:\.\d+)?/);
	return match ? Number(match[0]) : -1;
}

/**
 * رقم مرّ بـFloat في المحرك الأصلي (356.1f ← 356.1000061035156) يعود لما كتبه المصدر (#323 U-28).
 * لا يمس إلا قيمة هي Float32 بالضبط وفيها ذيل عشري طويل؛ 356.1 وأمثاله من نص المصدر تبقى كما هي.
 */
export function fromFloat32(n) {
	if (!Number.isFinite(n) || Number.isInteger(n) || Math.fround(n) !== n) return n;
	const short = Number(n.toPrecision(7));
	return Math.fround(short) === n ? short : n;
}

/**
 * رقم الفصل: ما قاله المصدر، وإلا ما يُقرأ من الاسم.
 *
 * `chapterNumber` يصل ‎-1 حين لا يضبطه المحلّل، وهي القيمة الافتراضية في
 * `SChapterImpl` لا رقمًا حقيقيًّا. والصفر فصلٌ صحيح (مقدّمة) فلا يُرفض.
 */
export function chapterNumberOf(chapter) {
	const given = Number(chapter?.chapterNumber);
	if (Number.isFinite(given) && given >= 0) return fromFloat32(given);
	return parseChapterNumber(chapter?.name);
}

// ───────────────────────── جمع النتائج ─────────────────────────

/**
 * يسأل كل المصادر معًا ويعيد ما ردّ وما سقط.
 *
 * `allSettled` لا `all`: مصدرٌ محجوب أو بطيء لا يجوز أن يمسح نتائج الأربعة
 * الباقين — والقارئ يفضّل أربعة مصادر على شاشة خطأ.
 */
export async function gather(sources, ask) {
	const settled = await Promise.allSettled(sources.map((source) => ask(source)));
	const ok = [];
	const failed = [];
	settled.forEach((result, index) => {
		if (result.status === 'fulfilled') ok.push({ source: sources[index], value: result.value });
		else failed.push({ source: sources[index], error: result.reason });
	});
	return { ok, failed };
}

/**
 * فهرسٌ يُبنى على دفعات.
 *
 * المصادر الخمسة لا تردّ معًا: أولها من الذاكرة في جزء من ثانية، وآخرها قد
 * ينزّل حزمته ويفكّ الـDEX فيتأخّر ثوانيَ. وانتظارُ الجميع قبل عرض شيء
 * يجعل الشاشة فارغةً طوال أبطأ مصدر. فالفهرس يبتلع كل دفعة عند وصولها،
 * ويقول عن كل عمل: أجديدٌ هو فتُرسم له بطاقة، أم نسخةٌ أخرى من عملٍ معروض؟
 *
 * `editions` هي نسخ العمل الواحد عند المصادر المختلفة، مرتّبةً كما وردت.
 * والغلاف يُؤخذ من أول نسخة تحمل واحدًا: مصدرٌ بلا غلاف لا يجعل البطاقة
 * فارغة وغيرُه يحمله.
 */
export function createWorkIndex() {
	const works = new Map();
	return {
		/** يعيد `null` لما لا عنوان له، وإلا `{ work, isNew }`. */
		add(entry) {
			const manga = entry?.manga;
			const key = normalizeTitle(manga?.title);
			if (!key) return null;
			const found = works.get(key);
			if (found) {
				found.editions.push(entry);
				found.thumbnailUrl ??= manga.thumbnailUrl ?? null;
				return { work: found, isNew: false };
			}
			const work = {
				key,
				title: manga.title,
				thumbnailUrl: manga.thumbnailUrl ?? null,
				editions: [entry],
			};
			works.set(key, work);
			return { work, isNew: true };
		},
		list() {
			return [...works.values()];
		},
	};
}

// ───────────────────────── الهوية الواحدة (ZERO DUPLICATE / ZERO WRONG MERGE) ─────────────────────────

/**
 * نطاقات لموقع واحد: نفس قاعدة البيانات ونفس أرقام المنشورات (فُحص حيًّا
 * 2026-10: mangalik.net وstarzmanga.com وsparkmanga.net وlink-manga.net
 * وmanga-lionz.org تعيد نفس الأعمال بنفس الأرقام). هي مصدر واحد في الهوية
 * والطلبات: نسخة واحدة تُسأل، والبقية بدائل.
 */
export const MIRROR_FAMILIES = Object.freeze([['mangalek', 'mangastarz', 'mangaspark', 'mangalink', 'mangalionz']]);
// الحزمة من المعرّف بصيغه الثلاث: `pkg`، `pkg@lang` (التكملة)، `pkg#sourceId` (إضافة من مستودع). كان «#رقم» يبقى ملتصقًا
// باسم الموقع («mangastarz#123»)، فمرايا مانجا ليك المثبّتة من المستودع لا تُعرف عائلة واحدة
export const sourcePackage = (sourceId) => String(sourceId ?? '').split('#')[0].split('@')[0];
const slugOfSource = (sourceId) => sourcePackage(sourceId).split('.').pop()?.toLowerCase() ?? '';
export function mirrorFamily(sourceId) {
	const slug = slugOfSource(sourceId);
	return MIRROR_FAMILIES.find((f) => f.includes(slug))?.[0] ?? String(sourceId);
}

/** أبجدية الكلمة: لاتينية (وأرقام) أو غيرها (عربي…). */
const scriptOf = (word) => (/[a-z0-9]/.test(word) ? 'latin' : 'other');

/** كلمات المفتاح المميِّزة (بلا حشو): «the magic emperor» ← [magic, emperor]. */
const wordsMemo = new Map(), looseMemo = new Map();
const keyWords = (key) => kept(wordsMemo, NORMAL_MAX, String(key ?? ''), (k) => Object.freeze(meaningful(normalizeTitle(k))));

/**
 * المفرد للمقارنة فقط (لا للعرض ولا للمفتاح): «machinations» ← «machination»،
 * «mercenarys» (ملكية فقدت فاصلتها في رابط) ← «mercenary»، «witches» ← «witch».
 * كلمة لاتينية من أربعة أحرف فأكثر؛ ما سواها كما هو. لا يُستعمل وحده دليلًا أبدًا:
 * إما داخل اسم بديل قاله المصدر، أو لعنوانين طويلين (ثلاث كلمات مميِّزة فأكثر).
 */
export function singular(word) {
	if (!/^[a-z]{4,}$/.test(word)) return word;
	if (/(?:ch|sh|x|z|ss)es$/.test(word)) return word.slice(0, -2);
	if (/[^aeiou]ies$/.test(word)) return `${word.slice(0, -3)}y`;
	if (/[^su]s$/.test(word)) return word.slice(0, -1);
	return word;
}
const looseJoin = (words) => words.map(singular).join(' ');
/** مفتاح المقارنة المرنة لعنوان: الكلمات المميِّزة بمفردها. */
export const looseKey = (title) => kept(looseMemo, NORMAL_MAX, String(title ?? ''), (t) => looseJoin(keyWords(t)));

/**
 * هل اسم البطاقة `key` من أسماء عملٍ آخر البديلة؟ يرجع الدليل أو null.
 *
 * بعض المصادر تكتب الأسماء البديلة نصًّا واحدًا بلا فاصل («امبراطور السحر
 * الامبراطور الشيطانى ديمونك امبرور Demonic Emperor»)، فلا يكفي التساوي:
 * نقبل المفتاح متتاليةً كاملة داخل الاسم البديل — بشرط كلمتين مميِّزتين
 * فأكثر و٨ أحرف، فكلمة واحدة شائعة («Magic») لا تدمج شيئًا أبدًا. ومفتاح بكلمة
 * واحدة لا يُقبل إلا مساويًا لاسم بديل كامل.
 *
 * والتساوي يقبل اختلاف المفرد والجمع والملكية («Machination» = «Machinations»
 * = «Mercenarys Machinations» في رابط) لاسمٍ من كلمتين مميِّزتين فأكثر: الاسم
 * البديل قاله المصدر نفسه، والفرق إملائي. أما «داخل نص أطول» فحرفيٌّ لا مرونة فيه.
 */
export function aliasEvidence(key, altNames) {
	return evidenceIn(keyWords(key), prepareNames(altNames));
}

const prepareNames = (names, exact = false) =>
	(names ?? []).filter((raw) => typeof raw === 'string').map((raw) => {
		const words = meaningful(normalizeTitle(raw));
		return { raw, words, loose: looseJoin(words), exact };
	});

/** نفس `aliasEvidence` على أسماء مطبَّعة مسبقًا (للفهرس: تُطبَّع مرة لكل عمل). */
function evidenceIn(words, prepared) {
	if (!words.length) return null;
	const joined = words.join(' ');
	const loose = looseJoin(words);
	const script = scriptOf(words[0]);
	for (const { raw, words: alt, loose: altLoose, exact } of prepared ?? []) {
		if (!alt.length) continue;
		if (alt.join(' ') === joined) return `= «${raw}»`;
		if (words.length < 2 || joined.replace(/\s/g, '').length < 8) continue;
		if (altLoose === loose) return `≈ «${raw}»`;
		// اسم من رابط المصدر (slug) يُقبل مساويًا فقط: الرابط قد يُقصّ عند طول ثابت
		if (exact) continue;
		// داخل نص أطول: يُقبل فقط إذا انتهى عند حدّ اسم واضح — أول النص أو آخره، أو
		// تغيّر الأبجدية (عربي↔لاتيني). «Attack on Titan» داخل «Attack on Titan
		// Requiem» يكمل اسمًا آخر بنفس الأبجدية: ليس دليلًا (عمل آخر).
		for (let i = 0; i + words.length <= alt.length; i++) {
			if (!words.every((w, j) => alt[i + j] === w)) continue;
			// والرقم يكمل الاسم لا يحدّه: «جوجوتسو كايسن» داخل «جوجوتسو كايسن 0» اسم جزء آخر
			const edge = (w) => w === undefined || (scriptOf(w) !== script && !/^\d+$/.test(w));
			if (edge(alt[i - 1]) && edge(alt[i + words.length])) return `⊂ «${raw}»`;
		}
	}
	return null;
}

const ORIGINAL_SCRIPT = /[\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uac00-\ud7af]/gu;
/**
 * العنوان الأصلي (هانغل/كانجي/كانا) من اسم بديل، أو null: الأحرف الأصلية وحدها بعد
 * NFKC بلا مسافات ولا ترقيم، أربعة فأكثر وغالبية الاسم. «魔皇大管家» نعم، «魔王» لا.
 * اسم بديل يجمع عدة أسماء في نص واحد («امبراطور السحر … Demonic Emperor») لا يُقرأ عنوانًا أصليًا.
 */
export function originalTitle(raw) {
	const text = String(raw ?? '').normalize('NFKC').replace(/[\s\p{P}\p{S}]/gu, '');
	const chars = text.match(ORIGINAL_SCRIPT) ?? [];
	if (chars.length < 4 || chars.length < text.length * 0.8) return null;
	// الأرقام جزء من المفتاح (ID3): كانت تُرمى فيصير «나 혼자만 레벨업» و«나 혼자만 레벨업 2» مفتاحًا واحدًا فيُدمج
	// الجزء الثاني بالأول. الأحرف الأصلية والأرقام بترتيبها؛ «第2部» و«시즌2» أحرفهما أصلية أصلًا
	return (text.match(new RegExp(`${ORIGINAL_SCRIPT.source}|\\d`, 'gu')) ?? []).join('');
}

/**
 * عنوانان لعمل واحد بلا اسم بديل: نفس الكلمات المميِّزة («Wistoria’s Wand and
 * Sword» = «WISTORIA: WAND AND SWORD»، كلمتان فأكثر)، أو نفسها بفرق مفرد/جمع
 * وملكية فقط («The Regressed Mercenary’s Machinations» = «The Regressed
 * Mercenary's Machination») في عنوان لاتيني من ثلاث كلمات مميِّزة فأكثر و١٢ حرفًا.
 * «The Witch»/«The Witches» و«Solo Leveling»/«Solo Levelings» لا تُدمج، والأرقام
 * (موسم، جزء) جزء من الكلمات فلا يلتقي «Season 2» و«Season 3».
 */
export function titleTwins(a, b) {
	const wa = keyWords(a);
	const wb = keyWords(b);
	if (wa.length !== wb.length || wa.length < 2) return false;
	if (wa.join(' ') === wb.join(' ')) return true;
	if (wa.length < 3 || wa.join('').length < 12) return false;
	if (![...wa, ...wb].every((w) => /^[a-z0-9]+$/.test(w))) return false;
	return wa.every((w, i) => w === wb[i] || singular(w) === singular(wb[i]));
}

/** «copy» و«copying»، و«grimoire» و«grimoires»: الكلمة نفسها بتصريف آخر. */
const sameRoot = (a, b) => a === b || (Math.min(a.length, b.length) >= 4 && (a.startsWith(b) || b.startsWith(a)));
const LINKING = new Set(['with', 'via', 'by', 'in', 'on', 'to', 'for', 'from', 'my', 'i', 'is', 'at', 'through']);
/**
 * كم يقرب عنوان من اسم عمل، من 0 إلى 1: كلمتان مميِّزتان مشتركتان فأكثر، وهي أغلب الأطول منهما («Copying Skills via Favorability» و«Copying
 * Skills with Affinity!» ثلثان). يستحق أن تُفتح صفحته ليُسأل عن أسمائه، وليس دليلًا وحده أبدًا.
 */
export function titleNear(a, b) {
	const [wa, wb] = [a, b].map((t) => keyWords(t).filter((w) => !LINKING.has(w)));
	const shared = wa.filter((w) => wb.some((x) => sameRoot(w, x))).length, near = shared / Math.max(wa.length, wb.length, 1);
	return shared >= 2 && near >= 0.6 ? near : 0;
}

/**
 * اسم العمل من رابطه في المصدر، لعنوانٍ غير لاتيني فقط: مانجا تايم يسمّي
 * العمل «المرتزق العائد لديه خطة» ورابطه `/manhwa/the-regressed-mercenarys-machinations#…`.
 * الرابط اسم المصدر نفسه للعمل — دليل يربط العربي بالإنجليزي بلا ترجمة ولا تخمين.
 * ثلاث كلمات مميِّزة فأكثر، ومساويًا فقط (`evidenceIn` بـexact).
 */
export function slugName(manga) {
	const title = String(manga?.title ?? '');
	if (!title || /[a-z]/i.test(title)) return null;
	let memoPath = null;
	try {
		const memo = typeof manga?.memo === 'string' ? JSON.parse(manga.memo) : manga?.memo;
		memoPath = memo?.path ?? null;
	} catch {
		memoPath = null;
	}
	for (const raw of [manga?.url, memoPath]) {
		const path = String(raw ?? '').split(/[?#]/)[0];
		const segments = path.split('/').filter(Boolean).reverse();
		for (const segment of segments) {
			let s;
			try {
				s = decodeURIComponent(segment);
			} catch {
				s = segment;
			}
			if (!/^[a-z0-9]+(?:[-_][a-z0-9]+){2,}$/i.test(s)) continue;
			const words = s.split(/[-_]+/);
			// معرّفات لا أسماء: أرقام أو سلاسل ست عشرية
			if (words.filter((w) => /^[a-z]{2,}$/i.test(w)).length < 3) continue;
			const name = words.join(' ');
			if (meaningful(normalizeTitle(name)).length >= 3) return name;
		}
	}
	return null;
}

/**
 * فهرس الأعمال بالهوية الواحدة (ZERO DUPLICATE / ZERO WRONG MERGE).
 *
 * `aliases`: Map<مفتاح العمل، أسماؤه البديلة> (المشحونة + ما تعلّمه الجهاز من صفحات
 * الأعمال). وكل نسخة قد تحمل أدلتها معها: `manga.altNames` (أسماء MangaDex البديلة في
 * القائمة نفسها) واسمها من رابطها (`slugName`).
 *
 * الأدلة حوافّ بين المفاتيح، والبطاقة مكوّن متصل منها. وتُحسب دفعةً واحدة عند
 * `list()` فالنتيجة لا تتبع ترتيب وصول المصادر:
 *   1. توأم عنوان (`titleTwins`).
 *   2. اسم بديل محفوظ يملكه عمل واحد. اسم يملكه عملان غير متصلين غامض: يُرفض.
 *   3. نسخة تقول «اسمي الآخر X» وX بطاقة: تنضم إليها. وإن أشارت لبطاقتين غير
 *      متصلتين فهي غامضة: تُرفض.
 * وحارسٌ فوق الكل: مصدرٌ (عائلة مرايا) يعرض العنوانين عملين منفصلين فهما عملان —
 * لا دمج أبدًا. دمج عملين مختلفين أسوأ من بطاقتين.
 *
 * مفتاح البطاقة ثابت بقاعدة لا بالترتيب: مالك أسماء محفوظة، وإلا الاسم الذي أشارت
 * إليه نسخ أكثر، وإلا الأطول، وإلا الأسبق أبجديًا.
 */
// الأسماء المحفوظة لا تتغير بين فهرس وآخر ما لم تتغير خريطتها (manga-alias-store يبني خريطة جديدة عند كل
// تعلّم)، فتُجهَّز مرة لكل خريطة. كانت تُعاد مع كل فهرس: فتح «مكتبتي» يبني سبعة فهارس (عدد كل تبويب)، فيُطبَّع
// جدول الأسماء كله سبع مرات على الخيط الرئيسي (≈400ms بإبطاء ×4) لحظة اللمس.
const preparedCache = new WeakMap();
const NOBODY = Object.freeze([]);
// وكل عمل يُفتح لأول مرة يتعلّم أسماءه فتُبنى خريطة جديدة: كان جدول الأعمال كله يُطبَّع من جديد مع كل فتحة (81ms بإبطاء ×4)
// في منتصف الانتقال. أسماء عمل لم تتغير تُؤخذ كما طُبِّعت
const preparedNames = new Map();
function namesOf(owner, names) {
	const key = names.join('\n'), was = preparedNames.get(owner);
	if (was?.key === key) return was.list;
	const list = prepareNames(names);
	preparedNames.set(owner, { key, list });
	return list;
}
function preparedAliases(aliases) {
	let hit = preparedCache.get(aliases);
	if (hit) return hit;
	const prepared = new Map();
	const byWord = new Map();
	for (const [owner, names] of aliases) {
		const list = namesOf(owner, names ?? []);
		prepared.set(owner, list);
		for (const { words } of list) for (const w of words) {
			const k = singular(w);
			if (!byWord.has(k)) byWord.set(k, new Set());
			byWord.get(k).add(owner);
		}
	}
	hit = { prepared, byWord, claimers: new Map() };
	preparedCache.set(aliases, hit);
	return hit;
}
/**
 * تعلّم الجهاز أسماء `keys` في الخريطة نفسها: يُحدَّث ما يخصها وحده. كانت كل عشرين بطاقة تبني جدول آلاف الأعمال من جديد وتعيد سؤال كل
 * اسم «من يملكك؟»، والمستخدم داخل عمل يضغط السهم فلا يُرد عليه (مقطع المالك من جواله، 31 ديسمبر 2026).
 */
export function aliasesTouched(aliases, keys) {
	const hit = preparedCache.get(aliases);
	if (!hit) return;
	const touched = new Set();
	for (const owner of keys) {
		for (const { words } of hit.prepared.get(owner) ?? []) for (const w of words) touched.add(singular(w));
		const names = aliases.get(owner);
		if (!names) { hit.prepared.delete(owner); continue; }
		const list = namesOf(owner, names);
		hit.prepared.set(owner, list);
		for (const { words } of list) for (const w of words) {
			const k = singular(w);
			touched.add(k);
			if (!hit.byWord.has(k)) hit.byWord.set(k, new Set());
			hit.byWord.get(k).add(owner);
		}
	}
	// جواب «من يملك هذا الاسم؟» يتغير لمن كلماته كلها في ما تغيّر، وما سواه باقٍ
	for (const key of hit.claimers.keys()) if (keyWords(key).every((w) => touched.has(singular(w)))) hit.claimers.delete(key);
}

/** مفتاح نسخة باسم مشترك: الاسم ثم بصمة قصيرة ثابتة للعائلة والرابط (يبقى مقروءًا ومرجعًا صالحًا `ext:`). */
export function editionScopedKey(title, family, url) {
	let h = 2166136261;
	for (const c of `${family}|${url ?? ''}`) h = Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0;
	return `${title} ~${h.toString(36)}`;
}

export function canonicalIndex({ aliases = new Map(), officialIds = new Map(), separate = new Set(), editionRefOf = null, ambiguous: sharedNames = new Set() } = {}) {
	const entries = [];
	const rejected = [];
	// مفتاح ← رقم AniList تحمله نسخة بنفسها (MangaDex links.al)، يكمّل officialIds (أرقام الأسماء)
	const editionOfficials = new Map();
	// الأسماء المحفوظة مطبَّعة مرة، وفهرس كلماتها (بالمفرد) فلا يُقارن اسم إلا بمن
	// يشاركه كلماته (آلاف الأعمال بلا كلفة تربيعية)
	const { prepared, byWord, claimers } = preparedAliases(aliases);
	const staticClaimers = (key) => kept(claimers, NORMAL_MAX, key, claimersOf);
	const claimersOf = (key) => {
		const words = keyWords(key), sets = [];
		for (const w of words) {
			const set = byWord.get(singular(w));
			if (!set) return NOBODY;
			sets.push(set);
		}
		if (!sets.length) return NOBODY;
		// من أندر كلمة: «the» و«of» عند آلاف الأعمال، والكلمة النادرة عند واحد أو اثنين
		sets.sort((a, b) => a.size - b.size);
		const out = [];
		for (const owner of sets[0]) if (owner !== key && sets.every((set) => set.has(owner)) && evidenceIn(words, prepared.get(owner))) out.push(owner);
		return out.sort();
	};

	let state = null;
	const compute = () => {
		if (state) return state;
		rejected.length = 0;
		const parent = new Map();
		const families = new Map(); // جذر ← Map<عائلة، Set<مفتاح>>
		// جذر ← معرّفاته الرسمية المؤكدة. معرّفان مختلفان في بطاقة واحدة = دمج خاطئ مؤكد (الخطة ب): يُرفض أيًّا كان الدليل
		const officials = new Map();
		const nodes = new Set();
		const touch = (k) => {
			if (!nodes.has(k)) {
				nodes.add(k);
				parent.set(k, k);
				families.set(k, new Map());
				const id = officialIds.get(k) ?? editionOfficials.get(k);
				officials.set(k, Number.isSafeInteger(id) ? new Set([id]) : new Set());
			}
		};
		const find = (k) => {
			let r = k;
			while (parent.get(r) !== r) r = parent.get(r);
			let c = k;
			while (parent.get(c) !== r) {
				const next = parent.get(c);
				parent.set(c, r);
				c = next;
			}
			return r;
		};
		for (const e of entries) {
			touch(e.own);
			const fam = families.get(e.own);
			if (!fam.has(e.family)) fam.set(e.family, new Set());
			fam.get(e.family).add(e.own);
		}
		/** مصدرٌ يعرض المفتاحين عملين منفصلين؟ */
		const conflict = (ra, rb) => {
			const fa = families.get(ra);
			const fb = families.get(rb);
			for (const [family, keys] of fa) {
				const other = fb.get(family);
				if (other && [...other].some((k) => !keys.has(k))) return family;
			}
			return null;
		};
		const union = (a, b, why) => {
			touch(a);
			touch(b);
			const ra = find(a);
			const rb = find(b);
			if (ra === rb) return true;
			const family = conflict(ra, rb);
			if (family) {
				rejected.push(`«${a}» ≠ «${b}» (${why}): ${family} يعرضهما عملين`);
				return false;
			}
			// فصلهما المستخدم (ID4): لا دليل يعيد دمجهما
			if (separate.size) {
				const keysOf = (r) => [r, ...[...families.get(r).values()].flatMap((set) => [...set])];
				const ka = keysOf(ra);
				const kb = keysOf(rb);
				if (ka.some((x) => kb.some((y) => separate.has(x < y ? `${x}|${y}` : `${y}|${x}`)))) {
					rejected.push(`«${a}» ≠ «${b}» (${why}): فصلهما المستخدم`);
					return false;
				}
			}
			const ids = new Set([...officials.get(ra), ...officials.get(rb)]);
			if (ids.size > 1) {
				rejected.push(`«${a}» ≠ «${b}» (${why}): معرّفان رسميان مختلفان (${[...ids].sort((x, y) => x - y).join(' ≠ ')})`);
				return false;
			}
			parent.set(rb, ra);
			officials.set(ra, ids);
			officials.delete(rb);
			for (const [f, keys] of families.get(rb)) {
				if (!families.get(ra).has(f)) families.get(ra).set(f, new Set());
				for (const k of keys) families.get(ra).get(f).add(k);
			}
			families.delete(rb);
			return true;
		};

		const entryKeys = [...new Set(entries.map((e) => e.own))].sort();
		// 0) الهوية (الخطة ب): نسخة رُبطت بعملها بدليل موثَّق (صفحة العمل، اسمها في صفحة المصدر، معرّف رسمي) تنضم إليه
		// في كل قائمة، مهما اختلف عنوانها. الحراس نفسها فوقها: مصدر يعرضهما عملين، فصل المستخدم، معرّفان مختلفان
		const linkTargets = new Set();
		if (editionRefOf) {
			for (const e of [...entries].sort((x, y) => (x.own < y.own ? -1 : x.own > y.own ? 1 : 0))) {
				const target = String(editionRefOf(e.entry) ?? '').replace(/^ext:/, '') || null;
				if (!target) continue;
				touch(target);
				if (union(target, e.own, 'هوية')) linkTargets.add(target);
			}
		}
		// 1) توائم العناوين: نفس المفتاح المرن
		const byLoose = new Map();
		for (const k of entryKeys) {
			const l = looseKey(k);
			if (!l) continue;
			if (!byLoose.has(l)) byLoose.set(l, []);
			byLoose.get(l).push(k);
		}
		for (const group of byLoose.values()) {
			for (let i = 0; i < group.length; i++) for (let j = i + 1; j < group.length; j++) {
				if (titleTwins(group[i], group[j])) union(group[i], group[j], 'توأم عنوان');
			}
		}
		// 2) الأسماء المحفوظة: من يملك هذا الاسم؟
		const contested = [];
		const staticOwners = new Set();
		for (const k of entryKeys) {
			if (aliases.has(k)) staticOwners.add(k);
			const owners = staticClaimers(k);
			for (const o of owners) staticOwners.add(o);
			if (owners.length === 1) union(owners[0], k, 'اسم بديل');
			else if (owners.length > 1) contested.push([k, owners]);
		}
		// 3) أدلة النسخ نفسها: «اسمي الآخر X» وX بطاقة
		const pointed = new Map();
		const pointers = new Map();
		for (const e of entries) {
			if (!e.names.length) continue;
			const own = pointers.get(e.own) ?? [];
			pointers.set(e.own, own.concat(e.names));
		}
		const words = new Map(entryKeys.map((k) => [k, keyWords(k)]));
		// نسخة تشير أسماؤها إلى عدة أعمال (مجموعة قصص قصيرة عند MangaDex تسرد أسماء قصصها): أسماؤها ليست
		// أسماءها، فلا يدمجها عنوان أصلي من بينها بإحدى القصص (الخطوة 4)
		const ambiguous = new Set();
		for (const [from, names] of [...pointers].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) {
			const targets = new Set();
			for (const l of new Set(names.map((n) => n.loose))) {
				// اسم من كلمتين مميِّزتين فأكثر: «Monster» وحده لا يشير إلى عمل بعينه
				for (const k of byLoose.get(l) ?? []) if (k !== from && words.get(k).length >= 2 && evidenceIn(words.get(k), names)) targets.add(k);
			}
			if (!targets.size) continue;
			const roots = new Set([...targets].map(find));
			roots.delete(find(from));
			if (roots.size > 1) {
				rejected.push(`«${from}» ← ${[...targets].map((t) => `«${t}»`).join(' / ')}`);
				ambiguous.add(from);
				continue;
			}
			for (const t of targets) {
				if (union(t, from, 'اسم من المصدر')) pointed.set(t, (pointed.get(t) ?? 0) + 1);
			}
		}
		// 2ب) اسم يملكه عملان: يُقبل فقط إن كانا عملًا واحدًا بأدلة أخرى
		for (const [k, owners] of contested) {
			const roots = new Set(owners.filter((o) => nodes.has(o)).map(find));
			if (roots.size === 1 && owners.every((o) => nodes.has(o))) union([...roots][0], k, 'اسم بديل');
			else rejected.push(`«${k}» ← ${owners.map((u) => `«${u}»`).join(' / ')}`);
		}

		// 4) العنوان الأصلي المشترك: «세계멸망전» عند MangaDex («World Extinction War») وعند
		// المصدر العربي («World Destruction War»). عنوان كوري/صيني/ياباني من أربعة أحرف فأكثر
		// ومطابق حرفيًا اسمٌ لعمل بعينه لا كلمة عامة؛ وحارس المصدر الواحد يبقى فوقه.
		const byOriginal = new Map();
		const noteOriginal = (k, raw) => {
			const o = originalTitle(raw);
			if (!o) return;
			if (!byOriginal.has(o)) byOriginal.set(o, new Set());
			byOriginal.get(o).add(k);
		};
		for (const k of entryKeys) for (const raw of aliases.get(k) ?? []) noteOriginal(k, raw);
		for (const e of entries) if (!ambiguous.has(e.own)) for (const n of e.names) noteOriginal(e.own, n.raw);
		// اسمٌ يحوي الآخر ويزيد عليه («The Ravages of Time» و«… Blue Hawk») جزءٌ ثانٍ أو جانبي يشارك
		// الأصل عنوانه غالبًا: لا يُدمج بهذا الدليل وحده
		const spinOff = (a, b) => {
			const wa = new Set(keyWords(a));
			const wb = new Set(keyWords(b));
			const [small, big] = wa.size <= wb.size ? [wa, wb] : [wb, wa];
			return small.size < big.size && [...small].every((w) => big.has(w));
		};
		for (const [o, keys] of [...byOriginal].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) {
			const list = [...keys].sort();
			for (let i = 1; i < list.length; i++) {
				if (spinOff(list[0], list[i])) { rejected.push(`«${list[0]}» ≠ «${list[i]}» (عنوان أصلي «${o}»): اسم جزء آخر`); continue; }
				union(list[0], list[i], `عنوان أصلي «${o}»`);
			}
		}

		// 5) المعرّف الرسمي المؤكد (ID1): بطاقتان طابق اسماهما عمل AniList نفسه مطابقة غير غامضة (manga-meta
		// matchMangaIdentity) عمل واحد. حارس «مصدر يعرضهما عملين» داخل union نفسه: يرفض ويُسجَّل في rejected
		const byOfficial = new Map();
		for (const k of entryKeys) {
			const id = officialIds.get(k) ?? editionOfficials.get(k);
			if (!Number.isSafeInteger(id)) continue;
			if (!byOfficial.has(id)) byOfficial.set(id, []);
			byOfficial.get(id).push(k);
		}
		for (const [id, list] of [...byOfficial].sort(([a], [b]) => a - b)) {
			for (let i = 1; i < list.length; i++) union(list[0], list[i], `معرّف رسمي ${id}`);
		}

		// البطاقات: مكوّن لكل جذر، بمفتاح ثابت
		const members = new Map();
		for (const k of nodes) {
			const r = find(k);
			if (!members.has(r)) members.set(r, []);
			members.get(r).push(k);
		}
		const repOf = new Map();
		for (const [r, keys] of members) {
			// مرجع عمل مربوط (فتحته وربطت نسخه) يبقى مفتاح بطاقته: لا يتبدل مرجع ما كُتبت به بياناتك
			const rank = (k) => [linkTargets.has(k) ? 0 : 1, staticOwners.has(k) ? 0 : 1, -(pointed.get(k) ?? 0), -k.length];
			const rep = [...keys].sort((a, b) => {
				const ra = rank(a);
				const rb = rank(b);
				return ra[0] - rb[0] || ra[1] - rb[1] || ra[2] - rb[2] || ra[3] - rb[3] || (a < b ? -1 : a > b ? 1 : 0);
			})[0];
			repOf.set(r, rep);
		}
		const keyOf = new Map();
		for (const k of nodes) keyOf.set(k, repOf.get(find(k)));
		const works = new Map();
		for (const e of entries) {
			const key = keyOf.get(e.own);
			let work = works.get(key);
			if (!work) {
				work = { key, title: e.entry.manga.title, thumbnailUrl: null, editions: [], aliases: [], keys: [] };
				works.set(key, work);
			}
			work.editions.push(e.entry);
			work.thumbnailUrl ??= e.entry.manga.thumbnailUrl ?? null;
			if (!work.keys.includes(e.own)) work.keys.push(e.own);
		}
		for (const work of works.values()) {
			// اسم العمل الأصلي يظهر أيًّا كان المصدر الذي وصل أولًا؛ والبقية أسماء بديلة
			const main = work.editions.find((ed) => normalizeTitle(ed.manga.title) === work.key);
			if (main) work.title = main.manga.title;
			for (const ed of work.editions) {
				const t = ed.manga.title;
				if (normalizeTitle(t) !== work.key && t !== work.title && !work.aliases.includes(t)) work.aliases.push(t);
			}
		}
		state = { works, keyOf, staticClaimers };
		return state;
	};

	const api = {
		rejected,
		/** المفتاح القانوني لعنوان (لربط مراجع قديمة بالعمل الذي صار جزءًا منه). */
		canonicalOf: (title) => {
			const own = normalizeTitle(title);
			if (!own) return '';
			const { keyOf } = compute();
			if (keyOf.has(own)) return keyOf.get(own);
			const owners = staticClaimers(own);
			if (owners.length === 1) return keyOf.get(owners[0]) ?? owners[0];
			return own;
		},
		/** مفتاح البطاقة التي صار إليها مفتاحُ نسخةٍ (`add` يعيد مفتاح النسخة نفسها). */
		keyOf: (own) => compute().keyOf.get(own) ?? own,
		/** يعيد `null` لما لا عنوان له، وإلا `{ key }` بمفتاح النسخة؛ البطاقة تُعرف عند `list()`. */
		add(entry) {
			const manga = entry?.manga;
			const title = normalizeTitle(manga?.title);
			if (!title) return null;
			// اسم يحمله أكثر من عمل (ولا معرّف رسمي يحسمه): مفتاح النسخة نفسها (العائلة والرابط) لا الاسم، فلا تندمج به
			// نسخة مصدر آخر بالاسم وحده. الأسماء البديلة والأدلة الأخرى تبقى تجمعها. مقياس الهوية: 63 دمجًا خاطئًا ← صفر
			// اسم يحمله أكثر من عمل رسمي ولا رقم له: لا يدمج نسخة بأخرى وحده (التكرار أهون من الدمج الخاطئ)
			const shared = (n) => sharedNames.has(n) && !officialIds.has(n);
			// رقم النسخة نفسها (MangaDex links.al): اسمها مشترك، أو رقم اسمها رقم عمل آخر («Shoukoku no Altair» قصة جانبية
			// برقم غير رقم الأصل) ← مفتاح الرقم نفسه، فتجتمع النسخ برقم واحد ولا تندمج المخالفة بالاسم
			const editionOfficial = Number.isSafeInteger(manga?.officialId) && manga.officialId > 0 ? manga.officialId : null;
			const titleOfficial = editionOfficials.get(title) ?? officialIds.get(title);
			const byNumber = editionOfficial != null && (sharedNames.has(title) || (Number.isSafeInteger(titleOfficial) && titleOfficial !== editionOfficial));
			const own = byNumber ? `${title} ~al${editionOfficial}` : shared(title) ? editionScopedKey(title, mirrorFamily(entry.sourceId), manga?.url) : title;
			if (editionOfficial != null && !Number.isSafeInteger(editionOfficials.get(own) ?? officialIds.get(own))) editionOfficials.set(own, editionOfficial);
			const names = prepareNames([...(Array.isArray(manga.altNames) ? manga.altNames : []), ...titleForms(manga.title).slice(1)].filter((n) => { const k = normalizeTitle(n); return k !== title && !shared(k); }));
			const slug = slugName(manga);
			if (slug) names.push(...prepareNames([slug], true));
			entries.push({ entry, own, family: mirrorFamily(entry.sourceId), names });
			state = null;
			return {
				key: own,
				get work() {
					return compute().works.get(api.keyOf(own));
				},
			};
		},
		list() {
			return [...compute().works.values()];
		},
	};
	return api;
}

/**
 * ترتيب قائمةٍ مدموجة من عدة مصادر، ثابت لا يتبع أيّ مصدر ردّ أولًا.
 *
 * كل مصدر يعطي ترتيبه هو (الأول عنده أول). الدرجة:
 *   - `popular`: مجموع (1 − الموضع/الطول) عبر المصادر — العمل الرائج في
 *     مصادر كثيرة وفي أعلاها يسبق.
 *   - `latest`: أقرب موضع نسبي في أي مصدر — الأحدث تحديثًا في أي مكان يسبق،
 *     والتعادل بعدد المصادر.
 *   - غيرهما (الكتالوج، البحث): مثل `popular`.
 * والتعادل الأخير بالعنوان المطبَّع، فالنتيجة واحدة في كل تشغيل.
 *
 * @param {Array<{ key: string }>} works
 * @param {Map<string, Array<{ pos: number, len: number }>>} positions
 */
export function rankListing(works, positions, kind = 'popular') {
	const score = (w) => {
		const seen = positions.get(w.key) ?? [];
		if (!seen.length) return { a: 0, b: 0 };
		if (kind === 'latest') {
			const best = Math.min(...seen.map((p) => p.pos / Math.max(1, p.len)));
			return { a: -best, b: seen.length };
		}
		const sum = seen.reduce((t, p) => t + (1 - p.pos / Math.max(1, p.len)), 0);
		return { a: sum, b: seen.length };
	};
	const scored = works.map((w) => ({ w, s: score(w) }));
	scored.sort((x, y) => y.s.a - x.s.a || y.s.b - x.s.b || (x.w.key < y.w.key ? -1 : x.w.key > y.w.key ? 1 : 0));
	return scored.map((x) => x.w);
}

/** يجمع نتائج المصادر في أعمال، كلُّ عمل ونسخُه. */
export function groupWorks(entries) {
	const index = createWorkIndex();
	for (const entry of entries) index.add(entry);
	return index.list();
}

/**
 * اتحاد فصول العمل عبر مصادره.
 *
 * فصلان برقم واحد يفوز أحدهما، والمرجَّح هو فصل المصدر الأكثر فصولًا لهذا
 * العمل: المصدر الذي بلغ ١٣٠٠ يتابعه صاحبُه، والذي وقف عند ١٢٠٠ هجره —
 * وترجيحُ الأول يعطي أحدث الترجمات لا أقدمها. والتساوي يُحسم بترتيب
 * المصادر كما وردت، فالنتيجة ثابتة لا تتبدّل بين تشغيلين.
 *
 * وما لا رقم له يُذيَّل بلا دمج عددي — يُنقّى من التكرار بالاسم وحده، إذ لا
 * سبيل إلى ترتيب فصلٍ لا يقول أين موضعه.
 */
/**
 * عدد الفصول كما يعدّه القارئ: الفصول الصحيحة فقط (128، 129)، والجانبية
 * (128.1، 128.2) والتمهيد (0) إضافات لا تُعدّ فصلًا. بهذا يطابق عددنا العدد
 * الرسمي (AniList) بدل 234 لعمل من 200 فصل. عملٌ بلا أرقام أصلًا يُعدّ بصفوفه.
 */
export function countMainChapters(rows) {
	let main = 0;
	for (const r of rows ?? []) {
		const n = Number(r?.number ?? chapterNumberOf(r));
		if (Number.isInteger(n) && n >= 1) main++;
	}
	return main || (rows?.length ?? 0);
}

/**
 * صف «فصل» بلا مسار حقيقي: Mangalek يرسل `{url:'n-a', name:'0', chapterNumber:-1}` لفصل غير متاح، فكان
 * يُقرأ «الفصل 0» من اسمه ويصير «أقدم غير مقروء» فيفتحه «ابدأ» (#323 U-30). لا يُفتح ولا يُعدّ.
 */
const PLACEHOLDER_URLS = new Set(['n-a', 'n/a', 'na', '#', 'null', 'undefined', 'about:blank']);
export function isPlaceholderChapter(chapter) {
	const url = chapter?.url;
	return typeof url === 'string' && PLACEHOLDER_URLS.has(url.trim().toLowerCase());
}

export function mergeChapters(editions, { rank = null } = {}) {
	const byNumber = new Map();
	const loose = new Map();
	const extra = [];
	// `rank` (اختياري): أولوية المصدر، الأصغر أولًا — المصادر الموثوقة تفوز بالفصل
	// حين تملكه، والبقية تكمل ما ينقصها. التساوي بعدد الفصول كما كان.
	const tier = (e) => (rank ? rank(e.sourceId) : 0);
	const ranked = [...editions].sort((a, b) => tier(a) - tier(b) || (b.chapters?.length ?? 0) - (a.chapters?.length ?? 0));

	for (const edition of ranked) {
		for (const chapter of edition.chapters ?? []) {
			if (isPlaceholderChapter(chapter)) continue;
			const number = chapterNumberOf(chapter);
			const row = {
				number,
				chapter,
				sourceId: edition.sourceId,
				label: edition.label,
				manga: edition.manga,
			};
			if (number < 0) {
				const key = normalizeTitle(chapter?.name);
				if (!loose.has(key)) loose.set(key, row);
			} else if (!byNumber.has(number)) {
				byNumber.set(number, row);
			} else {
				// المصدر نفسه يسرد فصلين مختلفين برقم واحد (موسمان، «فصل 1» و«فصل 1 الجزء 2»): لا يُسقط الثاني (RD7).
				// نسخ الفصل نفسه من فرق ترجمة مختلفة (MangaDex) تبقى واحدة: الاسم نفسه أو فريق آخر
				const first = byNumber.get(number);
				const sameEdition = first.sourceId === edition.sourceId && first.manga?.url === edition.manga?.url;
				const otherLink = chapter?.url && first.chapter?.url && chapter.url !== first.chapter.url;
				const sameTeam = (chapter?.scanlator ?? '') === (first.chapter?.scanlator ?? '');
				// الاسم آخر ما يُسأل: تطبيعه كان يجري لكل فصل في كل مصدر ثانٍ ولا يُستعمل، ثلث وقت فتح عمل بمئات الفصول
				if (sameEdition && otherLink && sameTeam && normalizeTitle(chapter?.name) !== normalizeTitle(first.chapter?.name)) extra.push(row);
			}
		}
	}

	const numbered = [...byNumber.values(), ...extra].sort((a, b) => b.number - a.number);
	return [...numbered, ...loose.values()];
}

export default {
	normalizeTitle,
	parseChapterNumber,
	chapterNumberOf,
	fromFloat32,
	gather,
	createWorkIndex,
	groupWorks,
	mergeChapters,
	rankListing,
};
