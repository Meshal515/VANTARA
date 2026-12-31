/** ضبط الشكل العام الذي ليس في المظهر المحفوظ (v35/appearance.js): صفوف البطاقات على الشاشة العريضة. */
import { definePrefs, pref } from '../prefs.js';

const WINDOW = Object.freeze([{ id: 'auto', name: 'تلقائيًا' }, { id: 'press', name: 'بالزر الأيمن' }, { id: 'off', name: 'مقفلة' }]);
const WAIT = Object.freeze([['0.5', 'نصف ثانية'], ['1', 'ثانية'], ['1.5', 'ثانية ونصف'], ['2', 'ثانيتان'], ['3', '3 ثوانٍ'], ['5', '5 ثوانٍ']].map(([id, name]) => ({ id, name })));

definePrefs([
  { id: 'look.cardWindow', group: 'look.rows', type: 'choice', scope: 'device', fallback: 'auto', options: WINDOW, title: 'تكبير العمل', note: 'معلوماته وأزراره تنفتح من غلافه. تلقائيًا حين تقف عليه، أو بالزر الأيمن وحده.', words: 'نافذة تكبير تمرير فأرة ماوس وقوف بطاقة قفل إيقاف كليك يمين' },
  { id: 'look.cardWait', group: 'look.rows', type: 'choice', scope: 'device', fallback: '0.5', options: WAIT, when: () => pref('look.cardWindow') === 'auto', title: 'بعد كم يكبر', note: 'وقفة كاملة كل مرة، ولو كبّرت عملًا قبله. وحركة الماوس تبدؤها من جديد.', words: 'ثانية ثواني وقت مهلة تأخير سرعة التكبير' },
  // قاعدة المالك: لا تمرير أفقي. الافتراضي صف مكتمل و«الكل»؛ ومن أراد قلب الصف من مكانه يشغّل أسهمه
  { id: 'look.shelfTurns', group: 'look.rows', type: 'toggle', scope: 'device', fallback: false, title: 'أسهم الصفوف', note: 'سهمان عند طرفي الصف يقلبانه صفحة كاملة. وبدونها صف مكتمل، والبقية في «الكل».', words: 'صف تقليب أسهم بطاقات أغلفة' },
]);
