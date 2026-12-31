/**
 * «القراءة» › خط الترجمة: خط الحوار، وخط كل نبرة وحجمها وثقلها. الأساس كما يختاره المترجم لكل عمل. التغيير يعيد الرسم ولا يعيد
 * الترجمة: يسافر داخل معرّف الحزمة (lettering.js)، فلا يدخل طلب النموذج.
 */
import { definePrefs, onPref, pref } from '../prefs.js';
import { VOICE_GROUPS, VOICE_SIZE, packs, withVoices } from '../lettering.js';

/** أسماء خطوطنا كما يعرفها الناس. الترتيب من الأهدأ إلى الأقوى. */
export const LETTER_FACES = Object.freeze([
  ['zain', 'زين'], ['plex', 'بلكس'], ['rubik', 'روبيك'], ['alexandria', 'الإسكندرية'], ['estedad', 'استعداد'], ['fustat', 'الفسطاط'], ['harmattan', 'هرمتان'], ['elmessiri', 'المسيري'], ['mirza', 'ميرزا'], ['markazi', 'مركزي'],
  ['scheherazade', 'شهرزاد'], ['alyamama', 'اليمامة'], ['beiruti', 'بيروتي'], ['kufam', 'كوفام'], ['baloo', 'بالو'], ['marhey', 'مرحي'], ['changa', 'تشانجا'], ['lalezar', 'لالِزار'], ['rage', 'غاضب'], ['creature', 'وحش'], ['lord', 'سيّد'], ['epic', 'ملحمي'], ['memory', 'ذكرى'], ['thought', 'رقعة'], ['playful', 'مرح'],
].map(([id, name]) => ({ id, name })));
export const VOICES = Object.freeze({
  speech: { title: 'الكلام', words: 'الحوار العادي' }, thought: { title: 'التفكير', words: 'تأمل ذكرى داخله' }, narration: { title: 'السرد', words: 'الراوي نظام لوحة' },
  shout: { title: 'الصراخ', words: 'نداء عالي' }, rage: { title: 'الغضب', words: 'تهديد عصبية' }, whisper: { title: 'الهمس والحزن', words: 'حنان منكسر خافت' }, fun: { title: 'المرح', words: 'مزاح ضحك' }, dread: { title: 'المهيب والمخيف', words: 'وحش ملك شيطان ملحمي' },
});
const FACE_OPTIONS = [{ id: 'pack', name: 'خطه الأصلي' }, ...LETTER_FACES];
export const LETTER_PREFS = Object.freeze([
  { id: 'tr.base', group: 'letters', type: 'choice', scope: 'account', fallback: 'auto', options: [{ id: 'auto', name: 'لكل عمل ما يناسبه', note: 'يختاره المترجم من طابع العمل، ولا يتشابه عملان متجاوران' }, ...packs.map((p) => ({ id: p.id, name: p.name, note: p.hint }))], title: 'طابع الخط', words: 'حزمة خط الترجمة' },
  ...VOICE_GROUPS.flatMap((g) => [
    { id: `tr.${g}.face`, group: 'letters', type: 'choice', look: 'font', scope: 'account', fallback: 'pack', options: g === 'speech' ? [{ id: 'pack', name: 'خط الطابع' }, ...LETTER_FACES.slice(0, 18)] : FACE_OPTIONS, title: 'الخط', words: VOICES[g].words },
    { id: `tr.${g}.size`, group: 'letters', type: 'range', scope: 'account', min: VOICE_SIZE[0], max: VOICE_SIZE[1], step: 5, unit: '%', fallback: 100, title: 'الحجم' },
    { id: `tr.${g}.bold`, group: 'letters', type: 'toggle', scope: 'account', fallback: false, title: 'أثقل' },
  ]),
]);
definePrefs(LETTER_PREFS);

export const basePack = () => (pref('tr.base') === 'auto' ? null : pref('tr.base'));
export const voicesNow = () => Object.fromEntries(VOICE_GROUPS.map((g) => { const face = pref(`tr.${g}.face`); return [g, { face: face === 'pack' ? null : face, size: pref(`tr.${g}.size`), bold: pref(`tr.${g}.bold`) }]; }));
export const voicedPack = (pack) => withVoices(pack, voicesNow());

/** من غيّر خطًا ثم أرجعه: ما رُسم بينهما يُرسم من جديد بالأصل. */
const USED = 'vantara.translate.letters.v1';
export const customized = () => { if (basePack() || voicedPack('') !== '') return true; try { return localStorage.getItem(USED) === '1'; } catch { return false; } };
const mark = (_, id) => { if (String(id).startsWith('tr.')) try { localStorage.setItem(USED, '1'); } catch { /* يُرسم الجديد وحده */ } };
onPref('*', mark);
