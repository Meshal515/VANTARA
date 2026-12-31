/**
 * مركز الإعدادات (المالك، 31 ديسمبر 2026): البحث، ثم حسابك، ثم «إدارة الخادم» لمالكه، ثم أسماء الصفحات سطرًا سطرًا. كل صفحة أسطر
 * قليلة بقيمها، وكل سطر يفتح ضبطه وحده. الصفحات في settings/pages.js، والضبط من التعريفات في settings/tune.js.
 */
import { renderAppearanceStudio } from './settings/appearance-studio.js';
import { renderHomeStudio } from './settings/home-studio.js';

/** بترتيب الاستعمال. `band` 1: ما تعيشه كل يوم. 2: حسابك وما حوله. */
export const CATEGORIES = Object.freeze([
  { id: 'privacy', band: 1, icon: 'users', title: 'الأصدقاء والخصوصية', words: 'ما يراه أصدقاؤك نشاط Discord' },
  { id: 'watch', band: 1, icon: 'play', title: 'المشاهدة', words: 'المشغل اللغات الصوت الترجمة الجودة' },
  { id: 'read', band: 1, icon: 'book', title: 'القراءة', words: 'المانجا القارئ ترجمة الفصول' },
  { id: 'appearance', band: 1, icon: 'palette', title: 'المظهر', words: 'الشكل الألوان رئيسيتي ترتيب الصفوف' },
  { id: 'content', band: 1, icon: 'puzzle', title: 'المحتوى', words: 'الكتالوجات الإضافات المصادر التحميلات المساحة' },
  { id: 'extras', band: 1, icon: 'spark', title: 'المزايا الإضافية', words: 'تشغيل إطفاء ميزة جديدة' },
  { id: 'alerts', band: 1, icon: 'bell', title: 'الإشعارات', words: 'التنبيهات' },
  { id: 'accounts', band: 2, icon: 'shield', title: 'الحساب والأمان', words: 'كلمة المرور PIN تبديل الخروج' },
  { id: 'sync', band: 2, icon: 'refresh', title: 'المزامنة والنسخ', words: 'نسخة احتياطية استعادة ربط AniList MyAnimeList Trakt' },
  { id: 'about', band: 2, icon: 'info', title: 'المساعدة', words: 'أبلغ عن مشكلة ما الجديد تحديث الإصدار' },
]);
/** صفحات داخل صفحات: على الكمبيوتر لها رجوع إلى أمها. */
const INNER = Object.freeze([
  { id: 'serverManage', icon: 'server', title: 'إدارة الخادم', words: 'الأعضاء الدعوات الطلبات مفتاح الترجمة لوحة المالك' },
  { id: 'trust', icon: 'users', title: 'الاسترداد والثقة' },
  { id: 'letters', icon: 'edit', title: 'خط الترجمة', parent: 'read' },
  { id: 'torrent', icon: 'magnet', title: 'التورنت', parent: 'watch' },
  { id: 'storage', icon: 'downloads', title: 'المساحة', parent: 'content' },
  { id: 'linkAnilist', icon: 'refresh', title: 'AniList', parent: 'sync' },
  { id: 'linkMal', icon: 'refresh', title: 'MyAnimeList', parent: 'sync' },
  { id: 'linkTrakt', icon: 'refresh', title: 'Trakt', parent: 'sync' },
  { id: 'rights', icon: 'info', title: 'الحقوق والتراخيص', parent: 'about' },
  { id: 'advanced', icon: 'sliders', title: 'المتقدم', parent: 'about' },
]);
export const parentOf = (id, { owner = false } = {}) => (id === 'trust' ? (owner ? 'serverManage' : 'accounts') : INNER.find((c) => c.id === id)?.parent ?? null);
/** ما لا شيء فيه لهذا الحساب على هذه المنصة لا يُعرض: الأصدقاء لحساب محلي، والقراءة حيث لا ضبط لها. */
export const visibleCategories = ({ localMode = false, reading = true } = {}) =>
  CATEGORIES.filter((c) => !(localMode && c.id === 'privacy') && !(!reading && c.id === 'read')).map((c) => (localMode && c.id === 'sync' ? { ...c, title: 'نسختك' } : c));
export const categoryOf = (id) => CATEGORIES.find((c) => c.id === id) ?? INNER.find((c) => c.id === id) ?? null;

/** «المظهر» صفحة بتبويبين، وكل واحد معاينة حية لا تُبنى من جديد وهي مفتوحة. */
export const STUDIOS = Object.freeze({ appearance: renderAppearanceStudio, myHome: renderHomeStudio });
export const LOOKS = Object.freeze([{ id: 'look', title: 'الشكل', render: STUDIOS.appearance }, { id: 'myHome', title: 'رئيسيتي', render: STUDIOS.myHome }]);
export const isStudio = (id) => id === 'appearance';
/** روابط قديمة وأسماء من شاشات أخرى: أين صار ما تقصده. */
const MOVED = Object.freeze({ myHome: ['appearance', 'myHome'], playback: ['read'], languages: ['watch'], player: ['watch'] });
export const placeOf = (id) => { const [pane, tab = null] = MOVED[id] ?? [id]; return { pane, tab }; };
