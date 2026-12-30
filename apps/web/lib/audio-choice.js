/**
 * أي مسار صوت يعمل حين يبدأ الفيديو (المالك، 30 ديسمبر 2026: «الأنمي دائمًا يجيني لغة روسية… التلقائية يابانية، والثانية
 * إنجليزية. السينما إنجليزية»). كان لا أحد يطلب لغة، فيعمل ما وسمه صانع الملف «افتراضيًا»، وكثير من ملفات الأنمي أولها روسي.
 *
 * خالصة بلا منصة. نسختها في أندرويد `anime/player/AudioChoice.kt`، ويثبت audio-choice.fixtures.json أنهما واحد: كل حالة
 * فيه تمر على النسختين.
 */

/** @typedef {{ id: number|string, lang?: string|null, name?: string|null, channels?: number, isDefault?: boolean, commentary?: boolean, described?: boolean }} AudioTrack */

/** رمز الترتيب «لغة العمل الأصلية». */
export const ORIGINAL = 'original';

/** لغة ← [رموز ISO، كلمات في اسم المسار]. الكلمة بحروف صغيرة كاملة، لا جزء كلمة. */
const LANGS = {
  ja: [['jpn', 'jp', 'jap'], ['japanese', 'japones', 'japonais', 'japanisch', 'nihongo', '日本語', '日文', '日语', '日語', 'يابانية', 'ياباني', 'اليابانية', 'الياباني', 'японский', 'японская']],
  en: [['eng'], ['english', 'ingles', 'inglese', 'anglais', 'englisch', '英語', '英语', 'إنجليزية', 'إنجليزي', 'الإنجليزية', 'انجليزي', 'انجليزية', 'английский', 'английская']],
  ar: [['ara'], ['arabic', 'arabe', 'عربي', 'عربية', 'العربية', 'العربي', 'арабский']],
  ru: [['rus'], ['russian', 'russe', 'russo', 'ruso', 'russisch', 'ロシア語', 'روسي', 'روسية', 'الروسية', 'русский', 'русская', 'дубляж', 'anilibria', 'anidub', 'shiza', 'animevost', 'anistar', 'lostfilm', 'newstudio', 'hdrezka', 'coldfilm', 'jaskier']],
  uk: [['ukr', 'ua'], ['ukrainian', 'أوكرانية', 'أوكراني', 'українська', 'український', 'укр', 'украинский']],
  ko: [['kor', 'kr'], ['korean', '한국어', '韓国語', 'كورية', 'كوري', 'корейский']],
  zh: [['chi', 'zho', 'cmn', 'yue', 'cn'], ['chinese', 'mandarin', 'cantonese', '中文', '国语', '國語', '粤语', '普通话', '中国語', 'صينية', 'صيني', 'китайский']],
  fr: [['fre', 'fra'], ['french', 'francais', 'français', 'truefrench', 'vff', 'vfq', 'فرنسية', 'فرنسي', 'французский']],
  es: [['spa', 'lat'], ['spanish', 'espanol', 'español', 'castellano', 'latino', 'castilian', 'إسبانية', 'إسباني', 'испанский']],
  de: [['ger', 'deu'], ['german', 'deutsch', 'allemand', 'ألمانية', 'ألماني', 'немецкий']],
  it: [['ita'], ['italian', 'italiano', 'italien', 'إيطالية', 'إيطالي', 'итальянский']],
  pt: [['por', 'ptbr', 'pob'], ['portuguese', 'portugues', 'português', 'brazilian', 'dublado', 'برتغالية', 'برتغالي']],
  tr: [['tur'], ['turkish', 'turkce', 'türkçe', 'تركية', 'تركي']],
  hi: [['hin'], ['hindi', 'हिन्दी', 'هندية', 'هندي']],
  id: [['ind'], ['indonesian', 'bahasa', 'إندونيسية', 'إندونيسي']],
  pl: [['pol'], ['polish', 'polski', 'lektor', 'بولندية', 'بولندي']],
  th: [['tha'], ['thai', 'ไทย', 'تايلندية']],
  vi: [['vie'], ['vietnamese', 'tiếng việt', 'فيتنامية']],
  fa: [['per', 'fas'], ['persian', 'farsi', 'فارسي', 'فارسية']],
  ta: [['tam'], ['tamil']],
  te: [['tel'], ['telugu']],
};
export const LANGUAGES = Object.freeze(Object.keys(LANGS));
const BY_CODE = new Map(Object.entries(LANGS).flatMap(([id, [codes]]) => [id, ...codes].map((c) => [c, id])));
const BY_WORD = new Map(Object.entries(LANGS).flatMap(([id, [, words]]) => words.map((w) => [w, id])));
/** لغات بلا مسافات بين كلماتها: يُبحث عنها داخل النص. */
const INSIDE = [...BY_WORD.keys()].filter((w) => /[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af\u0e00-\u0e7f]/.test(w) || w.includes(' '));
/** وسوم تقول «لا أعرف»، فيُقرأ الاسم. */
const UNKNOWN = new Set(['', 'und', 'unk', 'mis', 'mul', 'zxx', 'qaa', 'xx', 'none', 'null']);

const COMMENTARY = new Set(['commentary', 'commentaries', 'comentario', 'comentarios', 'commentaire', 'commentaires', 'kommentar', 'audiokommentar', 'комментарии', 'комментарий', 'комментариями', 'تعليق', 'معلق', 'المخرج']);
const DESCRIBED = new Set(['descriptive', 'described', 'description', 'dvs', 'audiodescription', 'audiodescripción', 'audiodescripcion', 'impaired', 'тифлокомментарий', 'тифлокомментарии', 'وصف', 'وصفي']);
/** موسيقى أو مؤثرات بلا كلام. */
const EXTRA = new Set(['karaoke', 'instrumental', 'isolated', 'soundtrack', 'bgm', 'ost']);
const ORIGINAL_WORDS = new Set(['original', 'оригинал', 'оригинальный', 'оригинальная', 'originale', 'أصلي', 'أصلية', 'الأصلي', 'الأصلية']);

const words = (text) => String(text ?? '').toLowerCase().split(/[^\p{L}\p{M}\p{N}]+/u).filter(Boolean);

/** رمز لغة واحد لكل كتاباتها: `jpn`، `ja-JP`، `JP` ← `ja`. ‏null = غير معروف. */
export function langCode(tag) {
  const base = String(tag ?? '').trim().toLowerCase().split(/[-_]/)[0];
  if (UNKNOWN.has(base)) return null;
  return BY_CODE.get(base) ?? BY_WORD.get(base) ?? (/^[a-z]{2,3}$/.test(base) ? base : null);
}

/** لغة مذكورة في اسم («Japanese 2.0»، «日本語»، «Дубляж»)، أو null. */
export function langInName(name) {
  const text = String(name ?? '').toLowerCase();
  const list = words(text);
  // «JP» وحدها رمز؛ «en» داخل جملة كلمة («Doublage en français»)
  if (list.length === 1 && list[0].length === 2 && BY_CODE.has(list[0])) return BY_CODE.get(list[0]);
  for (const w of list) { const id = BY_WORD.get(w) ?? (w.length >= 3 ? BY_CODE.get(w) : undefined); if (id) return id; }
  for (const w of INSIDE) if (text.includes(w)) return BY_WORD.get(w);
  // أسماء استوديوهات الدبلجة الروسية كثيرة ولا تنتهي: كتابة سيريلية بلا وسم لغة روسية ما لم تقل أوكرانية
  if (/[іїєґ]/.test(text)) return 'uk';
  return /[\u0400-\u04ff]/.test(text) ? 'ru' : null;
}

/** الوسم أولًا، ثم الاسم لمسار بلا وسم. */
export const trackLang = (track) => langCode(track?.lang) ?? langInName(track?.name);

/** ما ليس الحوار: تعليق أو وصف صوتي أو موسيقى. لا يعمل وحده أبدًا. */
export function isSideTrack(track) {
  if (track?.commentary || track?.described) return true;
  const raw = String(track?.name ?? ''), list = words(raw);
  return list.some((w) => COMMENTARY.has(w) || DESCRIBED.has(w) || EXTRA.has(w))
    || /コメンタリー|音声解説|副音声|评论|評論/.test(raw) || /(?:^|[^A-Za-z])AD(?:[^A-Za-z]|$)/.test(raw);
}
const saysOriginal = (track) => words(track?.name).some((w) => ORIGINAL_WORDS.has(w));

/** اسم المسار بلا أرقام ولا رموز: «English Dub 5.1» و«English Dub 2.0» واحد في الحلقة التالية. */
export const nameKey = (name) => words(name).filter((w) => !/^\d+(?:ch|kbps|khz)?$/.test(w)).join(' ');

const best = (list) => list.reduce((a, b) => {
  if (!a) return b;
  if (Boolean(b.isDefault) !== Boolean(a.isDefault)) return b.isDefault ? b : a;
  return (b.channels ?? 0) > (a.channels ?? 0) ? b : a;
}, null);

/**
 * @param {AudioTrack[]} tracks ما يستطيع الجهاز تشغيله، بترتيب الملف
 * @param {{ order?: string[], original?: string|null, choice?: { lang?: string|null, name?: string|null }|null }} [wish]
 *   order لغاتك بالترتيب وقد يكون فيها `original`؛ original لغة العمل الأصلية؛ choice ما اخترته بيدك لهذا العمل
 * @returns {{ id: number|string, lang: string|null, why: 'choice'|'order'|'original'|'unknown'|'foreign'|'side' }|null}
 *   foreign: كل لغاته معروفة وليس فيها لغة تفضّلها ولا لغة العمل: لا يُختار مصدره وحده ما دام غيره يحمل لغتك، وتُقال لك
 */
export function chooseAudio(tracks, { order = [], original = null, choice = null } = {}) {
  const all = (tracks ?? []).map((t) => ({ ...t, code: trackLang(t), side: isSideTrack(t) }));
  if (!all.length) return null;
  const out = (t, why) => ({ id: t.id, lang: t.code, why });
  const own = langCode(original);
  if (choice) {
    const key = nameKey(choice.name), lang = langCode(choice.lang);
    // المسار نفسه بالاسم (ولو كان تعليقًا: اخترته أنت)، ثم لغته
    const same = all.filter((t) => key && nameKey(t.name) === key && (!lang || !t.code || t.code === lang));
    const near = same.length ? same : all.filter((t) => lang && t.code === lang && !t.side);
    if (near.length) return out(best(near), 'choice');
  }
  const main = all.filter((t) => !t.side);
  if (!main.length) return out(best(all), 'side');
  for (const want of order) {
    const code = want === ORIGINAL ? own : want;
    const hits = main.filter((t) => (code ? t.code === code : saysOriginal(t)));
    if (hits.length) return out(best(hits), 'order');
  }
  const first = main.filter((t) => (own && t.code === own) || saysOriginal(t));
  if (first.length) return out(best(first), 'original');
  // مسار لا يقول لغته أقرب إلى الأصل من مدبلج معروف بلغة لا تريدها
  const unnamed = main.filter((t) => !t.code);
  if (unnamed.length) return out(best(unnamed), 'unknown');
  return out(best(main), 'foreign');
}

const MULTI = /\b(?:multi|dual)(?:[ ._-]?(?:audio|lang(?:uage)?s?))?\b|\+\s*(?:jap?|jpn|eng)\b/i;
const FLAG = { '🇯🇵': 'ja', '🇬🇧': 'en', '🇺🇸': 'en', '🇸🇦': 'ar', '🇪🇬': 'ar', '🇷🇺': 'ru', '🇺🇦': 'uk', '🇰🇷': 'ko', '🇨🇳': 'zh', '🇹🇼': 'zh', '🇫🇷': 'fr', '🇪🇸': 'es', '🇲🇽': 'es', '🇩🇪': 'de', '🇮🇹': 'it', '🇵🇹': 'pt', '🇧🇷': 'pt', '🇹🇷': 'tr', '🇮🇳': 'hi', '🇮🇩': 'id', '🇵🇱': 'pl', '🇹🇭': 'th', '🇻🇳': 'vi' };

/** اللغات التي يذكرها عنوان المصدر (أعلام Torrentio وكلمات الإصدار)، قبل فتح الملف. */
export function sourceLangs(text) {
  const raw = String(text ?? ''), found = new Set();
  for (const f of raw.match(/\p{Regional_Indicator}{2}/gu) ?? []) if (FLAG[f]) found.add(FLAG[f]);
  for (const w of words(raw)) { const id = BY_WORD.get(w) ?? (w.length === 3 ? BY_CODE.get(w) : undefined); if (id) found.add(id); }
  if (/[іїєґ]/i.test(raw)) found.add('uk'); else if (/[\u0400-\u04ff]/.test(raw)) found.add('ru');
  return [...found];
}

/** عنوان المصدر يقول لغات كلها غير ما تريد، ولا يقول متعدد الصوت: يتأخر في الترتيب ولا يُختار وحده ما دام غيره موجودًا. */
export function foreignSource(text, { order = [], original = null } = {}) {
  if (MULTI.test(String(text ?? ''))) return false;
  const langs = sourceLangs(text), wanted = new Set([...order.map((l) => (l === ORIGINAL ? langCode(original) : l)), langCode(original)]);
  return langs.length > 0 && !langs.some((l) => wanted.has(l));
}
