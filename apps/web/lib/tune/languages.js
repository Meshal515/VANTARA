/** «اللغات»: ما يُسمع وما يُقرأ، بترتيب الشخص. الافتراضي ما ذكره المالك (30 ديسمبر 2026)، ويتغير بضغطة. */
import { definePrefs } from '../prefs.js';
import { LANGUAGES } from '../languages.js';

/** لغة العمل نفسه: يابانية للأنمي، وكورية للدراما الكورية. */
export const ORIGINAL = 'original';
/** ما جعله صانع الملف أولًا. */
export const FILE = 'file';
const SPECIAL = Object.freeze([
  { id: ORIGINAL, name: 'لغة العمل الأصلية', native: 'اليابانية للأنمي، والكورية للدراما الكورية' },
  { id: FILE, name: 'صوت الملف كما هو', native: 'المسار الذي جعله صانع الملف أولًا' },
]);
const voices = Object.freeze([...SPECIAL, ...LANGUAGES]);
const audio = (section, title, fallback) => ({
  id: `audio.${section}`, group: `languages.${section}`, type: 'order', scope: 'account', options: voices, special: SPECIAL, fallback, title, add: 'أضف لغة',
  note: 'يعمل أول صوت موجود في الملف من هذا الترتيب.', empty: 'بلا ترتيب. يعمل صوت الملف كما هو.', words: 'صوت لغة دبلجة مدبلج مسار ياباني إنجليزي روسي',
});

export const LANGUAGE_PREFS = Object.freeze([
  audio('anime', 'صوت الأنمي', ['ja', 'en']),
  audio('cinema', 'صوت السينما', ['en', ORIGINAL]),
  { id: 'subs.langs', group: 'languages.subs', type: 'order', scope: 'account', options: LANGUAGES, fallback: ['ar', 'en'], title: 'الترجمة', add: 'أضف لغة',
    note: 'تظهر أول ترجمة موجودة من هذا الترتيب، من الفيديو أو من إضافات الترجمة.', empty: 'بلا لغات. اختر الترجمة بنفسك من المشغّل.', words: 'ترجمة عربي لغة سطور' },
  { id: 'subs.when', group: 'languages.subs', type: 'choice', scope: 'account', fallback: 'always', title: 'متى تظهر الترجمة', words: 'ترجمة إيقاف تلقائي',
    options: [{ id: 'always', name: 'دائمًا' }, { id: 'other', name: 'إذا كان الصوت بلغة أخرى' }, { id: 'never', name: 'لا تظهر وحدها' }] },
  { id: 'audio.ask', group: 'languages.ask', type: 'toggle', scope: 'account', fallback: true, title: 'اسألني قبل لغة خارج قائمتي', note: 'إذا لم تكن لغاتك في الملف، يقف الفيديو وتختار أنت.', words: 'روسي سؤال لغة غير موجودة' },
]);
definePrefs(LANGUAGE_PREFS);
