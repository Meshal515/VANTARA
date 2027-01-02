/**
 * بيان إصدار VANTARA — مصدر واحد لما هو VANTARA الآن على المنصتين.
 *
 * VANTARA منتج واحد بمنصتين: APK (أندرويد) وPWA (المتصفح: آيفون، آيباد،
 * كمبيوتر). نشارك الهوية والحساب والبيانات والوظائف العامة، ونختلف فقط حين
 * تفرض قدرة المنصة ذلك. هذا الملف يقول من يملك ماذا، والواجهة تسأل
 * `supports(name)` في `lib/capabilities.js` ولا تسأل عن اسم المنصة أبدًا.
 *
 * ثلاثة أشياء هنا:
 *   features  ما تقدّمه كل منصة (ثابت حسب القدرة).
 *   flags     مفاتيح الميزات الجديدة: تُفعَّل لمنصة أو لحسابات بعينها أو تُطفأ
 *             بسرعة لو ظهر خلل (تعديل هنا + دمج ⇒ يصل مع التحديث التالي).
 *   releases  سجل التحديثات للمستخدم، كل بند موسوم shared / apk / pwa.
 *
 * نسخة البناء الفعلية لكل منصة مستقلة: الـAPK من CI (`appVersion()`)، والويب
 * من بصمة القشرة. `version` هنا هو إصدار المنتج الذي يصفه سجل التحديثات.
 */

export const RELEASE = Object.freeze({
  product: 'VANTARA',
  version: '0.3.0',
  releaseDate: '2026-11-16',

  /**
   * نسخة مخطط البيانات المحلية (localStorage/IndexedDB). رفعها يعني ترحيلًا
   * في `lib/migrations.js` يعمل قبل أن تقرأ الواجهة أي بيانات.
   */
  schemaVersion: 2,

  /** أقدم نسخة ما زالت تتكلم مع الخادم والبيانات بلا كسر. */
  minimumSupported: Object.freeze({ apk: '0.0.1', web: '0.1.0' }),

  /** apk + pwa = مشتركة. منصة واحدة = حصرية لها بسبب قدرتها. */
  features: Object.freeze({
    accounts: ['apk', 'pwa', 'desktop'],
    social: ['apk', 'pwa', 'desktop'],
    majlis: ['apk', 'pwa', 'desktop'],
    library: ['apk', 'pwa', 'desktop'],
    progress: ['apk', 'pwa', 'desktop'],
    history: ['apk', 'pwa', 'desktop'],
    recommendations: ['apk', 'pwa', 'desktop'],
    manga: ['apk', 'pwa', 'desktop'],
    anime: ['apk', 'pwa', 'desktop'],
    cinema: ['apk', 'pwa', 'desktop'],
    updates: ['apk', 'pwa', 'desktop'],

    translation: ['apk'],
    autoTranslation: ['apk'],
    nativePlayer: ['apk', 'desktop'],
    nativeSources: ['apk'],
    apkUpdate: ['apk'],

    desktopAddons: ['desktop'],
    torrentPlayback: ['desktop'],
    webInstall: ['pwa'],
    webUpdate: ['pwa'],
    webSources: ['pwa'],
    webPlayer: ['pwa'],
  }),

  /**
   * مفاتيح الميزات. `enabled: false` يطفئها في كل مكان (مفتاح الطوارئ).
   * `platforms` يحصرها في منصة. لا حصر بأسماء الحسابات: الاسم يتكرر بين الخوادم، فلا يميّز حسابًا.
   * ميزة تحت مفتاح تحتاج الاثنين: features + flag.
   */
  flags: Object.freeze({
    animeWebSources: { enabled: true, platforms: ['pwa'] },
    pwaCinema: { enabled: true, platforms: ['pwa'] },
    mangaWebSources: { enabled: true, platforms: ['pwa', 'desktop'] },
  }),

  releases: Object.freeze([
    {
      version: '0.4.3', date: '2027-01-02',
      items: [
        { kind: 'new', platforms: ['apk'], icon: 'book', title: 'إنجليزي فقط', text: 'أعمال لم تصل للعربية في مصادرك، في «اكتشف» والرئيسية. لا يظهر عمل حتى يُفحص محتواه من أكثر من جهة، وما لا يُعرف لا يظهر' },
        { kind: 'fix', platforms: ['shared'], icon: 'message', title: 'المحادثات الخاصة في كل حساب', text: 'حساب نقصت من خادمه أعمال قديمة كانت محادثاته الخاصة لا تعمل. وما ترسله لشخص يبقى في محادثتكما، لا في المجلس' },
        { kind: 'improve', platforms: ['shared'], icon: 'image', title: 'الفريم كما رأيته', text: 'يصل صديقك بالصورة نفسها التي كانت أمامك، فورًا وبلا تجهيز' },
        { kind: 'new', platforms: ['shared'], icon: 'eye', title: 'من قرأها ومتى', text: 'وجهه تحت رسالتك حين يقرؤها، وضغطته تقول الوقت. وفي المجموعات ثلاثة وجوه ثم عدد الباقين' },
        { kind: 'improve', platforms: ['shared'], icon: 'bell', title: 'لكل إشعار كلمته', text: 'فريم أو مقطع أو رسالة أو ترشيح، ويفتح محادثته نفسها' },
      ],
    },
    {
      version: '0.4.2', date: '2027-01-02',
      items: [
        { kind: 'improve', platforms: ['apk'], icon: 'translate', title: 'تبييض أدق', text: 'يذهب حبر الكلام وحده، ويبقى ورق اللافتات والتنقيط والرسم تحته. وما ترجمته من قبل يُبيَّض من جديد حين تفتحه، بلا صرف' },
      ],
    },
    {
      version: '0.4.1', date: '2027-01-01',
      items: [
        { kind: 'fix', platforms: ['shared'], icon: 'image', title: 'البنرات بلا وميض', text: 'تقلب وترجع بسرعة فلا تظهر صورة عمل آخر لحظة، في الرئيسيات واكتشف' },
        { kind: 'fix', platforms: ['shared'], icon: 'palette', title: 'المظهر بلا سواد', text: 'حين تختار شكلًا يذوب السابق إلى الجديد أمامك' },
        { kind: 'new', platforms: ['shared'], icon: 'refresh', title: 'فيه تحديث', text: 'علامة «!» على الإعدادات حين ينزل جديد، وتجده أول الإشعارات. بلا نافذة تقاطعك' },
        { kind: 'improve', platforms: ['shared'], icon: 'server', title: 'مصدر التحديثات', text: 'انتقل المشروع إلى حساب vu1a في GitHub. تحديثك من داخل التطبيق كما هو' },
      ],
    },
    {
      version: '0.4.0', date: '2027-01-01',
      items: [
        { kind: 'new', platforms: ['apk'], icon: 'translate', title: 'ترجمة المانجا', text: 'صفحة الفصل تصير عربية في مكانها. شغّلها من الإعدادات، ثم «القراءة»، وضع مفتاحك' },
        { kind: 'new', platforms: ['shared'], icon: 'lock', title: 'الخاص', text: 'محادثة لكل صديق ومجموعات، مشفّرة بين أطرافها. تعمل بعد أن يحدّث مالك الخادم خادمه من التطبيق' },
        { kind: 'new', platforms: ['shared'], icon: 'moment', title: 'اللحظة', text: 'أرسل مشهدًا حتى 20 ثانية من داخل المشغّل، ويفتحه صديقك من مصدره' },
        { kind: 'new', platforms: ['shared'], icon: 'palette', title: 'الشكل', text: 'خمسة أشكال لصفحة العمل في كل قسم، وتراها تتغير قبل أن تختار' },
        { kind: 'improve', platforms: ['shared'], icon: 'refresh', title: 'آخر التحديثات', text: 'ما يجده جهاز واحد يصل كل من في الخادم، وسجلك يرجع على جهاز جديد' },
        { kind: 'improve', platforms: ['shared'], icon: 'users', title: 'الغرف', text: 'أصدقاؤك يرونك من لحظة الدخول، ولكل داخل سطره، واسم المصدر بدل رمزه' },
      ],
    },
    {
      version: '0.3.0', date: '2026-11-16',
      items: [
        { kind: 'new', platforms: ['shared'], icon: 'bell', title: 'الإشعارات', text: 'فصل جديد في مفضلتك ورسالة في المجلس توصلك، حتى والتطبيق مقفل على الجوال' },
        { kind: 'new', platforms: ['shared'], icon: 'downloads', title: 'التحميلات', text: 'تحميل ذكي أو يدوي للمانجا والأنمي والسينما، يكمل في الخلفية، والمانجا تقرأها بلا إنترنت' },
        { kind: 'new', platforms: ['shared'], icon: 'users', title: 'شاهدوا معًا', text: 'غرفة واحدة، المضيف يبدأ والكل يتابع بنفس اللحظة والحلقة' },
        { kind: 'new', platforms: ['apk'], icon: 'puzzle', title: 'الإضافات', text: 'مدير إضافات جديد يشغّل CloudStream وAniyomi داخل التطبيق' },
        { kind: 'improve', platforms: ['shared'], icon: 'palette', title: 'ألوانك', text: 'كل قسم بلونه الذي تختاره، والنص فوقه يبقى واضحًا' },
        { kind: 'improve', platforms: ['pwa'], icon: 'grid', title: 'الكمبيوتر', text: 'تصميم كامل للشاشات الكبيرة: صفحات غنية، بلا تمرير جانبي' },
      ],
    },
    {
      version: '0.2.2', date: '2026-10-04', items: [
        { kind: 'fix', platforms: ['pwa'], text: 'بطاقات سيرفرات الإضافات تعرض اسم الخدمة بدل مفتاحها الداخلي، والأسماء الطويلة تبقى داخل البطاقة على الجوال والكمبيوتر' },
        { kind: 'fix', platforms: ['pwa'], text: 'توضيح تعذر روابط التورنت وDASH والرؤوس الخاصة والروابط المنتهية بدل نتيجة فارغة؛ النتائج الصالحة تصل دون تشغيل تلقائي' },
        { kind: 'improve', platforms: ['pwa'], text: 'رسائل أوضح عند رفض المضيف الوصول أو غياب رابط صالح؛ رفض الخدمة الخارجية لا يعني أن هناك سيرفرًا جاهزًا' },
      ],
    },
    {
      version: '0.2.1', date: '2026-10-04', items: [
        { kind: 'new', platforms: ['shared'], text: 'مكتبة إضافات جديدة ببطاقات واضحة، بحث وفلاتر، واستكشاف خدمات عامة معروفة؛ تفاصيل الشبكة والتشخيص داخل إدارة الإضافة' },
        { kind: 'new', platforms: ['shared'], text: 'تثبيت الإضافات من رابط أو نص JSON أو ملفات وحزم متعددة، مع معاينة واختيار الإضافات قبل الحفظ' },
        { kind: 'fix', platforms: ['shared'], text: 'إعادة تثبيت الإضافة المطابقة لا تستبدلها ولا تعلق بسبب جلسة مفتوحة، وتظهر الإضافة في مكتبتك بعد التثبيت' },
        { kind: 'improve', platforms: ['pwa'], text: 'توافق Stremio يستند إلى أنواع وموارد وفلاتر الخدمة الفعلية؛ إضافات الترجمة التي تحتاج إعدادًا تتميز عن الأعطال والنتائج الفارغة' },
        { kind: 'improve', platforms: ['shared'], text: 'حالة الإضافة تستند إلى استجابات حقيقية لكل قدرة؛ تحديث ومراجعة الصلاحيات وتعطيل ورجوع إلى النسخة السابقة' },
        { kind: 'improve', platforms: ['pwa'], text: 'كتالوج الإضافة يفتح الأعمال داخل الأقسام، والسيرفرات والنتائج تبقى تدريجية؛ الوصول لخيار جاهز لا يشغل الفيديو تلقائيًا' },
      ],
    },
    {
      version: '0.2.0', date: '2026-10-04', items: [
        { kind: 'fix', platforms: ['shared'], text: 'زر خيارات السينما بجانب رشّح؛ صورة العمل تعود لعرضها وموضعها الأصليين دون مساحة جانبية محجوزة' },
        { kind: 'improve', platforms: ['pwa'], text: 'قائمة ترجمة خفيفة ولوحة تعديل مستقلة للترجمة المنفصلة: توقيت حي بخطوة 0.10 ثانية، حجم وموضع عند دعم المتصفح، دون إعادة تشغيل الفيديو' },
        { kind: 'fix', platforms: ['pwa'], text: 'صورة الحلقة والسيرفرات جنبًا إلى جنب على الكمبيوتر بلا إخفاء أول الخيارات، وموضع صورة بنر البروفايل ينزل على الكمبيوتر دون تغيير حجمه؛ الجوال كما كان' },
        { kind: 'new', platforms: ['shared'], text: 'زر خيارات العمل في الأنمي والسينما لاختيار مكانهما في أفضل 5 بنفس خانات البروفايل الموجودة' },
        { kind: 'new', platforms: ['pwa'], text: 'خانة إضافات ثابتة لكل الأقسام: تثبيت برابط manifest.json مع معاينة القدرات والمضيفين قبل التثبيت وفلاتر للمانجا والأنمي والسينما والترجمة' },
        { kind: 'new', platforms: ['pwa'], text: 'تصفح المصدر المختار وحده، مع بحث وكتالوج وتحميل المزيد بحسب ما يدعمه؛ إضافات Remote v1 وStremio تعمل بعقود بيانات دون تشغيل كود خارجي' },
        { kind: 'improve', platforms: ['pwa'], text: 'اكتشاف جودات HLS المعلنة تدريجيًا وإبقاء 1440p و4K عند توفرهما فعليًا، دون انتظار بقية السيرفرات لعرض أول خيار جاهز' },
        { kind: 'fix', platforms: ['pwa'], text: 'تشخيص واضح لحظر المضيف HTTP 403 و429 و503 وصفحات التحقق، بدل اعتبارها فيديو جاهزًا أو نجاحًا بصفر روابط' },
        { kind: 'new', platforms: ['shared'], text: 'ترجمات إضافية حقيقية من مزود Stremio متوافق ومثبت: تصل في الخلفية دون تأخير الفيديو؛ اختيارها بيدك ولا تغير السيرفر' },
        { kind: 'improve', platforms: ['pwa'], text: 'الترجمة من الفيديو والترجمات الإضافية في ورقة واحدة داخل المزيد، مع خيار إيقاف وتنظيف المسارات عند تبديل السيرفر أو الحلقة؛ الترجمة المحروقة ليست مسارًا قابلًا للتحكم' },
        { kind: 'improve', platforms: ['apk'], text: 'ربط إضافات الترجمة بزر الترجمة الأصلي عبر شبكة APK المعزولة؛ وصول النتيجة لا يعيد تجهيز الفيديو، والاختيار الصريح يحفظ موضعه وحالة الوقف' },
        { kind: 'improve', platforms: ['pwa'], text: 'إعدادات وصحة الإضافات منفصلة عن المكتبة والقارئ، وتحديث الإضافة يُراجع قبل تطبيقه وينتظر انتهاء الجلسة، مع رجوع للنسخة السابقة' },
        { kind: 'improve', platforms: ['shared'], text: 'المصادر الحالية تبقى مستقلة عن الإضافات الخارجية؛ التورنت وخادم localhost والإضافات التي تحتاج تحققًا غير مدعوم لا تُعرض كرابط جاهز' },
      ],
    },
    {
      version: '0.1.1',
      date: '2026-10-03',
      items: [
        { kind: 'improve', platforms: ['pwa'], text: 'شعار PWA المميز والاسم vantara بحروف صغيرة لتمييز التطبيق المثبت عن APK' },
        { kind: 'fix', platforms: ['pwa'], text: 'منع ظهور صفحات مانجا سابقة عند فتح فصل بنفس الاسم في مانجا أخرى؛ كاش القارئ يميز مسار العمل الخاص بكل فصل' },
        { kind: 'fix', platforms: ['pwa'], text: 'زر تحديث التطبيق يفحص تحديث PWA، ويعرض تعذّر التحقق عند انقطاع الشبكة بدل ادعاء أن النسخة حديثة' },
        { kind: 'improve', platforms: ['pwa'], text: 'الإعدادات وما الجديد يعرضان رقم بناء PWA المثبت على جهازك، مستقلًا عن رقم APK، مع تاريخ الإصدار وكامل تفاصيله' },
        { kind: 'fix', platforms: ['pwa'], text: 'فحص التحديث عند فتح التطبيق، وإظهار ما الجديد أيضًا بعد وصول تحديث تلقائي في الإقلاع التالي' },
        { kind: 'fix', platforms: ['pwa'], text: 'تبقى ملفات النسخة الحالية متسقة أثناء تنزيل التحديث؛ تطبيق النسخة الجديدة يعيد التحميل بعد موافقتك' },
        { kind: 'fix', platforms: ['shared'], text: 'ظهور أول سيرفر جاهز دون دخول المشغّل تلقائيًا؛ اختيار السيرفر والجودة يبقى بيدك، والبقية تُفحص في الخلفية' },
        { kind: 'fix', platforms: ['shared'], text: 'فصل جودات المضيف الواحد في قائمة السيرفرات ونشر الجاهزية لكل جودة فور اكتمال فحصها' },
        { kind: 'fix', platforms: ['shared'], text: 'تجربة العنوان الأصلي والبديل بالتوازي لتقليل انتظار البحث، وإبقاء البحث غير المكتمل قابلًا لإعادة المحاولة' },
        { kind: 'fix', platforms: ['shared'], text: 'اكتشاف alias الخاص بـMegaMax وجمع مراياه تدريجيًا دون انتظار مرآة بطيئة لعرض نتيجة جاهزة' },
        { kind: 'fix', platforms: ['pwa'], text: 'إضافة المضيفات البديلة الموثقة ضمن عائلاتها فقط، وفحص كل قفزة تحويل لمنع الانتقال من عائلة مضيف إلى أخرى' },
        { kind: 'fix', platforms: ['shared'], text: 'استمرار المحاولة بعد 404 عام من مرآة قديمة، والتوقف عن إعادة محاولة المرشح عند رسالة حذف صريحة أو HTTP 410' },
        { kind: 'fix', platforms: ['shared'], text: 'تصنيف صفر روابط كفشل واضح في التشخيص، وإضافة تفاصيل المضيف والمدة والجودة وحدود التحقق' },
        { kind: 'fix', platforms: ['apk'], text: 'OkAnime يجرب سيرفرات الصفحة أولًا، مع الحفاظ على Aniyomi كمسار احتياطي' },
        { kind: 'improve', platforms: ['apk'], text: 'إبقاء سباق IPv6 وIPv4 وإضافة IPv6 إلى اتصال DNS-over-HTTPS؛ التشخيص يسجل عائلة الاتصال الناجح ومدته ومرحلة الفشل' },
      ],
    },
    {
      version: '0.1.0',
      date: '2026-10-02',
      items: [
        { kind: 'new', platforms: ['pwa'], text: 'VANTARA في المتصفح: آيفون وآيباد وكمبيوتر، بنفس حسابك ومكتبتك' },
        { kind: 'new', platforms: ['pwa'], text: 'المانجا والأنمي والسينما تعمل من المتصفح مباشرة' },
        { kind: 'new', platforms: ['shared'], text: 'شاهد أنمي مصدر أنمي ثانٍ، وAnime4up بأدنى أولوية' },
        { kind: 'improve', platforms: ['shared'], text: 'تصميم جديد للإعدادات، وإحصائيات المتابعة في القائمة الجانبية' },
        { kind: 'fix', platforms: ['apk'], text: 'سيرفرات أسرع: مرايا StreamHG بطلب عادي بدل المتصفح المخفي' },
      ],
    },
  ]),
});

/** بنود السجل التي تخص منصة: المشتركة + الخاصة بها. الأحدث أولًا. */
export function releaseNotesFor(platform, releases = RELEASE.releases) {
  return releases
    .map((r) => ({ ...r, items: r.items.filter((it) => it.platforms.includes('shared') || it.platforms.includes(platform)) }))
    .filter((r) => r.items.length);
}

/**
 * «ما الجديد» مرة لكل إصدار، لا بعد كل تحديث (المالك، 30 ديسمبر: «صارت تجي كل ما أحدث»). 0.3.0 عُرض للجميع بنافذته
 * القديمة المحذوفة، فمن لا سجل عنده يُعدّ قد رآه. يعلّم الإصدار مقروءًا ويعيد هل كان جديدًا.
 */
const SEEN_KEY = 'vantara.whatsNew.seen';
export function unseenRelease(storage = globalThis.localStorage, releases = RELEASE.releases) {
  const version = releases[0]?.version;
  try {
    if (!version || (storage.getItem(SEEN_KEY) ?? '0.3.0') === version) return false;
    storage.setItem(SEEN_KEY, version);
    return true;
  } catch { return false; }
}
