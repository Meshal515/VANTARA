/**
 * مركز الإعدادات: صفحة رئيسية لفئات، وكل فئة تفتح صفحة خياراتها وحدها (`settingsPane` بنظام
 * الصفحات نفسه). الخيارات القديمة كلها باقية بمفاتيحها؛ هنا ترتيبها. «المظهر» و«رئيسيتي» في settings/ بمعاينة حية
 * (قرار المالك، 30 ديسمبر 2026: حل محل اللقطات الثابتة وقراره الأقدم «ليست معاينة حية»).
 */

import { renderAppearanceStudio } from './settings/appearance-studio.js';
import { renderHomeStudio } from './settings/home-studio.js';

/**
 * الفئات بترتيب المالك (اعتماد 4 ديسمبر 2026، docs/brand/DECISIONS.ar.md): تجربتك، المحتوى، أنت، ثم المساعدة والمتقدم.
 * `band`: المجموعة التي تظهر تحتها في الرئيسية. `groups`: مجموعات الإعدادات القديمة التي انتقلت إليها (للاختبار والتوثيق).
 */
export const CATEGORIES = Object.freeze([
  { id: 'appearance', band: 'تجربتك', icon: 'palette', title: 'المظهر', sub: 'شكل الصفحات والبنر واللون والحركة', groups: ['المظهر'] },
  { id: 'myHome', band: 'تجربتك', icon: 'home', title: 'رئيسيتي', sub: 'رتّب صفوفها', groups: [] },
  { id: 'alerts', band: 'تجربتك', icon: 'bell', title: 'الإشعارات', sub: 'الجوال وداخل التطبيق والأنواع', groups: ['التنبيهات'] },
  { id: 'languages', band: 'المشاهدة والقراءة', icon: 'globe', title: 'اللغات', sub: 'صوت الأنمي والسينما والترجمة', groups: [] },
  { id: 'playback', band: 'المشاهدة والقراءة', icon: 'play', title: 'التشغيل والقراءة', sub: 'الترجمة العربية وملفاتها', groups: ['الترجمة', 'ملفات الترجمة على الجوال'] },
  { id: 'addons', band: 'المحتوى', icon: 'puzzle', title: 'الإضافات والمصادر', sub: 'مصادر المحتوى التي أضفتها', groups: [] },
  { id: 'storage', band: 'المحتوى', icon: 'downloads', title: 'التحميلات والتخزين', sub: 'المساحة على جهازك وما يُحذف بأمان', groups: [] },
  { id: 'privacy', band: 'أنت', icon: 'eye', title: 'الخصوصية والأصدقاء', sub: 'ما يراه أصدقاؤك وما تراه أنت', groups: ['ما يراه أصدقاؤك', 'ما تراه أنت'] },
  { id: 'accounts', band: 'أنت', icon: 'shield', title: 'الحساب والأمان', sub: 'رمز PIN وكلمة المرور وتبديل الحساب', groups: ['الحساب', 'الخصوصية'] },
  { id: 'sync', band: 'أنت', icon: 'refresh', title: 'المزامنة والنسخ الاحتياطي', sub: 'حالة المزامنة والمزامنة الآن', groups: ['حالة المزامنة', 'المحتوى'] },
  { id: 'extras', band: '', icon: 'spark', title: 'المزايا الإضافية', sub: 'مزايا صغيرة تشغّلها أو تطفئها', groups: [] },
  { id: 'about', band: '', icon: 'info', title: 'المساعدة وعن التطبيق', sub: 'أبلغ عن مشكلة، ما الجديد، الإصدار', groups: ['المساعدة', 'عن التطبيق'] },
  { id: 'advanced', band: '', icon: 'sliders', title: 'المتقدم', sub: 'أدوات Debug ومنطقة الخطر', groups: ['أدوات Debug', 'الواجهة الأصلية', 'فحص المصادر', 'منطقة الخطر', 'قراءة المصادر في الويب'] },
]);
const SUB_PANES = Object.freeze([
  { id: 'serverManage', icon: 'server', title: 'إدارة الخادم', sub: 'هوية الخادم والدعوات والأعضاء والترحيل', groups: [] },
  { id: 'trust', icon: 'users', title: 'الاسترداد والثقة', sub: 'أعضاء VANTARA Trust الموثوقون', groups: [] },
]);
/**
 * الفئات التي فيها شيء لهذا الحساب على هذه المنصة. فئة تفتح صفحة فارغة لا تُعرض: المزامنة لحساب محلي، و«التشغيل
 * والقراءة» حيث لا ترجمة (كل خياراتها اليوم للترجمة).
 */
export const visibleCategories = ({ localMode = false, translation = false } = {}) =>
  CATEGORIES.filter((c) => !(localMode && c.id === 'sync') && !(!translation && c.id === 'playback'));
export const categoryOf = (id) => CATEGORIES.find((c) => c.id === id) ?? SUB_PANES.find((c) => c.id === id) ?? null;

/** الفئتان اللتان تُعرضان استوديو بمعاينة حية: صفحتهما لا تُبنى من جديد وهي مفتوحة (الإطار الحي يبقى نفسه). */
export const STUDIOS = Object.freeze({ appearance: renderAppearanceStudio, myHome: renderHomeStudio });
export const isStudio = (id) => Object.hasOwn(STUDIOS, id ?? '');
