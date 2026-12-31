/**
 * العدد مع معدوده بالعربية الصحيحة.
 *
 * «4 مصدر» و«2 فصل» أخطاء يلاحظها كل قارئ عربي. قواعد العدد: واحد بلفظ
 * المفرد، اثنان بالمثنّى، من ثلاثة إلى عشرة بالجمع، ومن أحد عشر فما فوق
 * بالمفرد المنصوب. والأرقام تبقى غربية كما في بقية الواجهة.
 */

const FORMS = {
  chapter: ['فصل واحد', 'فصلان', 'فصول', 'فصلًا'],
  episode: ['حلقة واحدة', 'حلقتان', 'حلقات', 'حلقة'],
  season: ['موسم واحد', 'موسمان', 'مواسم', 'موسمًا'],
  source: ['مصدر واحد', 'مصدران', 'مصادر', 'مصدرًا'],
  work: ['عمل واحد', 'عملان', 'أعمال', 'عملًا'],
  day: ['يوم', 'يومين', 'أيام', 'يومًا'],
  page: ['صفحة واحدة', 'صفحتان', 'صفحات', 'صفحة'],
  new: ['جديد واحد', 'جديدان', 'جديدة', 'جديدًا'],
  friend: ['صديق واحد', 'صديقان', 'أصدقاء', 'صديقًا'],
  op: ['عملية واحدة', 'عمليتان', 'عمليات', 'عملية'],
  device: ['جهاز واحد', 'جهازان', 'أجهزة', 'جهازًا'],
  minute: ['دقيقة', 'دقيقتين', 'دقائق', 'دقيقة'],
  member: ['عضو واحد', 'عضوان', 'أعضاء', 'عضوًا'],
  message: ['رسالة واحدة', 'رسالتين', 'رسائل', 'رسالة'],
  chat: ['محادثة واحدة', 'محادثتين', 'محادثات', 'محادثة'],
  person: ['شخص واحد', 'شخصان', 'أشخاص', 'شخصًا'],
  room: ['غرفة واحدة', 'غرفتان', 'غرف', 'غرفة'],
  hour: ['ساعة', 'ساعتين', 'ساعات', 'ساعة'],
  addon: ['إضافة واحدة', 'إضافتان', 'إضافات', 'إضافة'],
  update: ['تحديث واحد', 'تحديثان', 'تحديثات', 'تحديثًا'],
  language: ['لغة واحدة', 'لغتان', 'لغات', 'لغة'],
  site: ['موقع واحد', 'موقعان', 'مواقع', 'موقعًا'],
};

/**
 * @param {number} n
 * @param {keyof typeof FORMS} noun
 */
export function countLabel(n, noun) {
  const [one, two, few, many] = FORMS[noun];
  const count = Math.abs(Math.trunc(n));
  if (count === 0) return `0 ${few}`;
  if (count === 1) return one;
  if (count === 2) return two;
  // المئة والألف وما شابهها تأخذ المفرد: «100 فصل»
  const lastTwo = count % 100;
  if (lastTwo === 0) return `${count} ${noun === 'day' ? 'يوم' : one.split(' ')[0]}`;
  if (lastTwo >= 3 && lastTwo <= 10) return `${count} ${few}`;
  return `${count} ${many}`;
}

/** «9 حلقات جديدة»، «فصلان جديدان»، «12 فصلًا جديدًا»: الصفة تتبع معدودها. واحدة لا تُذكر: البطاقة نفسها تقولها. */
export function freshLabel(n, noun) {
  if (!(n > 1)) return null;
  const many = n % 100 > 10;
  const word = noun === 'chapter' ? (n === 2 ? 'جديدان' : many ? 'جديدًا' : 'جديدة') : n === 2 ? 'جديدتان' : 'جديدة';
  return `${countLabel(n, noun)} ${word}`;
}

/** بطاقات الشاشة العريضة تقول الكلمة كاملة؛ والجوال يبقى برمزه القصير كما صُمّم. */
export const wideCards = () => globalThis.matchMedia?.('(min-width: 700px)').matches === true;
/** «الموسم 2 · الحلقة 5» بدل «م2 ح5». موسم رقمه سنة (برنامج يومي): الحلقة وحدها تكفي. */
export const episodeUnit = (season, episode, wide = wideCards()) => {
  if (season == null || season >= 1900) return `الحلقة ${episode}`;
  return wide ? `الموسم ${season} · الحلقة ${episode}` : `م${season} ح${episode}`;
};
/** ما نزل ومتى: «9 حلقات جديدة · قبل ساعة». على الجوال الوقت وحده، والعدد بجانب الرقم. */
export const releaseNote = (n, noun, when, wide = wideCards()) => [wide ? freshLabel(n, noun) : null, when].filter(Boolean).join(' · ');
/** كم بقي من حلقة أو فيلم: «بقي 43 دقيقة»، «بقي ساعتين و5 دقائق». */
export function leftLabel(position, duration) {
  if (!(duration > 0) || !(position < duration)) return null;
  const m = Math.max(1, Math.round((duration - (position ?? 0)) / 60_000)), h = Math.floor(m / 60);
  return `بقي ${[h && countLabel(h, 'hour'), m % 60 && countLabel(m % 60, 'minute')].filter(Boolean).join(' و')}`;
}
