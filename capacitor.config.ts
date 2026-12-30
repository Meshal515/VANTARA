import type { CapacitorConfig } from '@capacitor/cli';

/**
 * قشرة أندرويد.
 *
 * الواجهة تبقى كما هي: WebView يقدّم `apps/web` محليًا. لا إعادة كتابة Native
 * بلا داعٍ — المطلوب APK يُثبَّت ويُحدَّث، لا تطبيق مكتوب مرتين.
 *
 * `androidScheme: 'https'` يجعل أصل الصفحة `https://localhost`، وهو الأصل
 * المسموح في CORS عند الـWorker. تركه على `http` يعطي أصلًا آخر فيفشل كل طلب
 * مزامنة بخطأ يبدو كانقطاع شبكة.
 */
const config: CapacitorConfig = {
  appId: 'com.vantara.app',
  appName: 'VANTARA',
  webDir: 'apps/web',
  // Capacitor في نسخة Debug يطبع وسائط كل نداء إضافة في سجل الجهاز، من JavaScript ومن Java: مفاتيح واعتمادات ونصوص صفحات.
  // إطفاؤه هنا هو الوحيد الذي يوقف الاثنين (رحلة «مفتاح الترجمة» تثبته على الجهاز).
  loggingBehavior: 'none',
  android: {
    // لا محتوى مختلط: خادم المحتوى يُوصل عبر Cloudflare Tunnel وهو https.
    // الاستثناء الوحيد للشبكة المحلية مضبوط في network_security_config.xml.
    allowMixedContent: false,
    // الواجهة تستعمل color-mix (111) في ألوانها كلها. على أقدم منها كانت تُفتح بألوان مكسورة بلا سبب ظاهر لصاحبها.
    minWebViewVersion: 111,
  },
  server: {
    androidScheme: 'https',
    // عارض أقدم من المطلوب: صفحة تقول ما ينقص وتفتح المتجر، وتسمح بالدخول على أي حال
    errorPath: 'old-webview.html',
  },
  // أسود من أول إطار: الأبيض الافتراضي يُنتج وميضًا قبل تحميل الصفحة
  backgroundColor: '#000000',
};

export default config;
