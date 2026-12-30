/**
 * أنواع D1 وبيئة الـWorker، مكتوبة يدويًا.
 *
 * البديل `@cloudflare/workers-types` يضيف تبعية وقفلًا جديدًا مقابل ما نستعمله
 * فعلًا: أربع دوال من D1 وثلاثة globals. ما هنا هو سطح الاستخدام كاملًا، ولو
 * نما الاستخدام تُضاف الحزمة.
 */

export interface D1Result<T = unknown> {
  results: T[];
  success: boolean;
  meta: { changes?: number; last_row_id?: number };
}

export interface D1PreparedStatement {
  bind(...values: unknown[]): D1PreparedStatement;
  first<T = unknown>(): Promise<T | null>;
  all<T = unknown>(): Promise<D1Result<T>>;
  run(): Promise<D1Result>;
}

export interface D1Database {
  prepare(query: string): D1PreparedStatement;
  /** ذرّية: الدفعة كلها تنجح أو لا شيء منها — وهذا ما يجعل السحب لقطة متسقة. */
  batch<T = unknown>(statements: D1PreparedStatement[]): Promise<D1Result<T>[]>;
  exec(query: string): Promise<{ count: number; duration: number }>;
}

export interface Env {
  DB: D1Database;
  /** مؤقت فقط لمهايئ الـWorker القديم داخل secure-index؛ لا يخرج للعميل. */
  VANTARA_SESSION_SECRET: string;
  /** يوقّع access token v2 نفسه الذي يفهمه Worker وContent API. */
  VANTARA_IDENTITY_SECRET: string;
  /** HMAC لبيانات pairing/device؛ D1 لا يخزن credential خامًا. */
  VANTARA_DEVICE_PEPPER: string;
  /** سر تهيئة لمرة واحدة يحمي /v1/server/bootstrap من الاستيلاء قبل إنشاء المالك الأول. */
  VANTARA_BOOTSTRAP_SECRET?: string;
  /** أصول مسموح لها بالطلب. فاصلة بينها. */
  ALLOWED_ORIGINS?: string;
  /** نسخة حزمة الخادم الشخصي (plain_text من التطبيق عند الإنشاء والتحديث). */
  VANTARA_BUNDLE_VERSION?: string;
  /** اختياري: مفتاح OpenAI للترجمة. غيابه = «الترجمة غير مفعّلة»، والباقي يعمل. */
  OPENAI_API_KEY?: string;
  /** VANTARA Together: غرفة لكل Durable Object. غيابه (الاختبارات) = 503 لمسارات Together فقط. */
  TOGETHER?: import('./together.ts').DONamespace;
  /** اختياري: النموذج (الافتراضي gpt-6-luna)، ومستوى التفكير، وحد الصفحات الأسبوعي لكل حساب. */
  TRANSLATE_MODEL?: string;
  TRANSLATE_EFFORT?: string;
  /** اختياري: طبقة OpenAI للصفحة المفتوحة (الافتراضي fast) وللمقدّمة (الافتراضي flex)؛ `default` = العادية. و`TRANSLATE_REVIEW=off` يوقف نظرة المحرّر. */
  TRANSLATE_SERVICE_TIER?: string;
  TRANSLATE_BACKGROUND_TIER?: string;
  TRANSLATE_REVIEW?: string;
  TRANSLATE_WEEKLY_PAGES?: string;
  /**
   * من تُفتح له الترجمة (أسماء مستخدمين أو معرّفات، بفواصل). غير مضبوط: الحساب الذي
   * ترجم أكثر الصفحات وحده (صاحبها أثناء التطوير)، والبقية يرون «قيد التطوير».
   */
  TRANSLATE_USERS?: string;
  TRANSLATE_WEEKLY_CHAPTERS?: string;
  TRANSLATE_MONTHLY_BUDGET_USD?: string;
  /** سقف العضو الواحد في الشهر، من لوحة المالك (`translation-key.ts`) لا من أسرار العامل. */
  TRANSLATE_MEMBER_BUDGET_USD?: string;
  /** اختياري: «رفيق» على DeepSeek. غياب المفتاح = «رفيق غير مهيّأ». */
  DEEPSEEK_API_KEY?: string;
  DEEPSEEK_BASE_URL?: string;
  RAFIQ_MODEL?: string;
  /** من يُفتح له رفيق (أسماء أو معرّفات بفواصل). غير مضبوط: من فُتحت له الترجمة (صاحب الحساب). */
  RAFIQ_USERS?: string;
  RAFIQ_MONTHLY_BUDGET_USD?: string;
  /** مالك المجلس (أسماء أو معرّفات بفواصل): شارة المالك وحذف رسائل غيره واسم المجلس. يُقرأ فقط على خادم بلا سجل تأسيس (server_bootstrap)، ولا مالك مكتوب في الكود. */
  VANTARA_OWNERS?: string;
  /** مفتاح تفعيل/تراجع بوابة الإصدارات ("1" = مفعّل، فارغ أو "off" = معطّل للطوارئ). */
  ENFORCE_VERSION_GATE?: string;
  /** الحد الأدنى العام لإصدار Stable (احتياطي لـAndroid/Windows/Web Stable). */
  MIN_STABLE_VERSION?: string;
  MIN_STABLE_ANDROID_VERSION?: string;
  MIN_STABLE_WINDOWS_VERSION?: string;
  MIN_STABLE_WEB_VERSION?: string;
  /** الحدود الدنيا المستقلة لقنوات Debug (لا تختلط أبدًا بأرقام Stable). */
  MIN_DEBUG_ANDROID_VERSION?: string;
  MIN_DEBUG_WINDOWS_VERSION?: string;
  MIN_DEBUG_WEB_VERSION?: string;
}

export interface ExecutionContext {
  waitUntil(promise: Promise<unknown>): void;
}
