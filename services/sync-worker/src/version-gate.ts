/**
 * بوابة الحد الأدنى للإصدارات (Stable وDebug، لكل منصة باستقلال تام) — تعمل قبل أي استعلام D1.
 *
 * السياسة المعتمدة:
 * - التحديث الإجباري = نادر جدًا (للقطوع المعمارية الحرجة كـVANTARA ZERO فقط)،
 *   بينما 98% من التحديثات يدوية واختيارية من داخل «الإعدادات ← تحديث التطبيق».
 * - الحدود الدنيا ثابتة عند خط الأساس المعتمد ولا ترتفع تلقائيًا مع التحديثات العادية.
 * - مفتاح التراجع للطوارئ: `ENFORCE_VERSION_GATE` (`""` أو `"off"` = معطّل بالكامل).
 * - لا تُخلط أرقام إصدارات القنوات أبدًا (Stable `0.0.233` ≠ Android Debug `0.0.3558` ≠ Windows Debug `0.4.100`).
 * - مسارات التحقق من الإصدار والصحة والصور وWebSocket (`/health`، `/v1/version`، `/v1/media/*`، `/v1/together/rooms/:code/ws`) متاحة دائمًا.
 */

import type { Env } from './types.ts';

export type VersionChannel = 'stable' | 'debug';
export type VersionPlatform = 'android' | 'windows' | 'web';

export type VersionGateEnv = Pick<
  Env,
  | 'ENFORCE_VERSION_GATE'
  | 'MIN_STABLE_VERSION'
  | 'MIN_STABLE_ANDROID_VERSION'
  | 'MIN_STABLE_WINDOWS_VERSION'
  | 'MIN_STABLE_WEB_VERSION'
  | 'MIN_DEBUG_ANDROID_VERSION'
  | 'MIN_DEBUG_WINDOWS_VERSION'
  | 'MIN_DEBUG_WEB_VERSION'
>;

export const UPDATE_URLS: Readonly<Record<VersionChannel, Readonly<Record<VersionPlatform, string>>>> = {
  stable: {
    android: 'https://github.com/Meshal515/VANTARA/releases/latest',
    windows: 'https://github.com/Meshal515/VANTARA/releases/latest',
    web: 'https://vantara-bcf.pages.dev',
  },
  debug: {
    android: 'https://github.com/Meshal515/VANTARA/releases/tag/debug-channel',
    windows: 'https://github.com/Meshal515/VANTARA/releases/tag/windows-debug-channel',
    web: 'https://web-debug.vantara-bcf.pages.dev',
  },
};

export const UPDATE_URL = UPDATE_URLS.stable.android;

export type ParsedVersion = readonly [number, number, number, number, number];

export function parseVersion(raw: string | null | undefined): ParsedVersion | null {
  const value = String(raw ?? '').trim();
  const m = /^(\d+)\.(\d+)\.(\d+)(?:-preview\.(\d+))?$/.exec(value);
  if (!m) return null;
  return [
    Number(m[1]),
    Number(m[2]),
    Number(m[3]),
    m[4] == null ? 1 : 0,
    Number(m[4] ?? 0),
  ];
}

export function compareVersion(a: ParsedVersion, b: ParsedVersion): -1 | 0 | 1 {
  for (let i = 0; i < a.length; i += 1) {
    if (a[i]! !== b[i]!) return a[i]! > b[i]! ? 1 : -1;
  }
  return 0;
}

function validMin(raw: string | null | undefined): string | null {
  const v = String(raw ?? '').trim();
  if (!v || /^(0|off|false|disabled)$/i.test(v)) return null;
  return parseVersion(v) ? v : null;
}

/** هل بوابة الحظر مفعّلة؟ (`ENFORCE_VERSION_GATE = ""` أو `"off"` = مفتاح تراجع فوري). */
export function isVersionGateEnforced(env: VersionGateEnv): boolean {
  const flag = (env.ENFORCE_VERSION_GATE ?? '').trim().toLowerCase();
  if (flag === '0' || flag === 'off' || flag === 'false' || flag === 'disabled') return false;
  if (flag === '1' || flag === 'on' || flag === 'true' || flag === 'enabled') return true;
  // توافق خلفي: إذا لم يُضبط ENFORCE_VERSION_GATE وكان MIN_STABLE_VERSION مضبوطًا صراحةً
  return Boolean(validMin(env.MIN_STABLE_VERSION));
}

export function normalizeChannel(raw: string | null | undefined): VersionChannel {
  return String(raw ?? '').trim().toLowerCase() === 'debug' ? 'debug' : 'stable';
}

export function normalizePlatform(raw: string | null | undefined): VersionPlatform {
  const v = String(raw ?? '').trim().toLowerCase();
  if (v === 'windows' || v === 'win32' || v === 'desktop') return 'windows';
  if (v === 'web' || v === 'pwa') return 'web';
  return 'android';
}

/** يرجع الحد الأدنى الخاص بقناة ومنصة محددتين، بلا أي خلط بين القنوات. */
export function activeMinVersionFor(
  env: VersionGateEnv,
  channel: VersionChannel,
  platform: VersionPlatform,
): string | null {
  if (!isVersionGateEnforced(env)) return null;
  if (channel === 'debug') {
    if (platform === 'windows') return validMin(env.MIN_DEBUG_WINDOWS_VERSION);
    if (platform === 'web') return validMin(env.MIN_DEBUG_WEB_VERSION);
    return validMin(env.MIN_DEBUG_ANDROID_VERSION);
  }
  const fallback = validMin(env.MIN_STABLE_VERSION);
  if (platform === 'windows') return validMin(env.MIN_STABLE_WINDOWS_VERSION) ?? fallback;
  if (platform === 'web') return validMin(env.MIN_STABLE_WEB_VERSION);
  return validMin(env.MIN_STABLE_ANDROID_VERSION) ?? fallback;
}

/** للتوافق الخلفي مع الاختبارات السابقة. */
export function activeMinStableVersion(env: VersionGateEnv): string | null {
  return activeMinVersionFor(env, 'stable', 'android');
}

const EXEMPT_GET_PATHS = new Set(['/health', '/v1/version']);

/**
 * مسارات لا يستطيع المتصفح أو نظام أندرويد إرفاق ترويسات `x-vantara-*` معها أبدًا:
 * 1) صور الحسابات والبانرات (`<img src=".../v1/media/<hash>">` أو CSS `background-image`).
 * 2) ترقية WebSocket لغرف المشاهدة الجماعية (`/v1/together/rooms/:code/ws` — المتصفح يمرر البروتوكول الفرعي فقط).
 * 3) خدمة إشعارات أندرويد الخلفية الأصلية (`NotifyWorker.kt`: `/v1/notify/pending` و`/v1/notify/seen` و`DELETE /v1/notify/device`).
 */
function isHeaderlessNativeOrBrowserPath(path: string, method: string): boolean {
  if (method === 'GET' && path.startsWith('/v1/media/')) return true;
  if (method === 'GET' && path.startsWith('/v1/together/') && path.endsWith('/ws')) return true;
  if (method === 'GET' && path === '/v1/notify/pending') return true;
  if (method === 'POST' && path === '/v1/notify/seen') return true;
  if (method === 'DELETE' && path === '/v1/notify/device') return true;
  return false;
}

/**
 * مسارات الدخول الخفيفة المسموحة للنسخ القديمة كي لا تعلق على «تأكد من النت»
 * وتستطيع الدخول والوصول إلى «الإعدادات ← تحديث التطبيق» للتحديث من داخل التطبيق.
 * تكلفتها ضئيلة جدًا (مرة واحدة عند الدخول فقط) مقارنة باستعلامات الـPolling.
 */
function isEntryPathForLegacyUpdate(path: string, method: string): boolean {
  if (method === 'GET' && path === '/v1/accounts') return true;
  if (method === 'POST' && path === '/v1/session') return true;
  if (path.startsWith('/v1/device/')) return true;
  // الانضمام إلى خادم: نسخ أُرسلت شاشة انضمامها بلا ترويسات النسخة (حتى 241) لا تُحبس خارج كل خادم. طلب لمرة.
  if (method === 'GET' && path === '/v1/server/prejoin') return true;
  if (method === 'POST' && (path === '/v1/membership/request' || path === '/v1/membership/cancel')) return true;
  if (method === 'GET' && path === '/v1/membership/status') return true;
  return false;
}

/**
 * مسارات الـPolling الصاخبة في النسخ القديمة (مثل `/v1/updates` كل 5 ثوانٍ):
 * نرد عليها برد فارغ خفيف بـ0 قراءات D1 حتى لا تغرق القاعدة ولا تزعج المستخدم بأخطاء
 * أثناء ذهابه إلى «الإعدادات ← تحديث التطبيق».
 */
function legacyZeroD1Stub(path: string, method: string, cors: Record<string, string>): Response | null {
  if (method === 'GET' && path === '/v1/updates') {
    return jsonResponse({ events: [], nextBefore: null, updateRequired: true }, 200, cors);
  }
  if (method === 'POST' && path === '/v1/updates/observe') {
    return jsonResponse({ ok: true, created: 0, updateRequired: true }, 200, cors);
  }
  if (method === 'GET' && path === '/v1/updates/twins') {
    return jsonResponse({ works: [], updateRequired: true }, 200, cors);
  }
  if (method === 'POST' && (path === '/v1/source-latest' || path === '/v1/source-latest/claim')) {
    return jsonResponse({ ok: true, updateRequired: true }, 200, cors);
  }
  if (path === '/v1/presence') {
    return jsonResponse({ ok: true, content: [], updateRequired: true }, 200, cors);
  }
  if (method === 'GET' && path === '/v1/pulse') {
    return jsonResponse({ ok: true, rev: 0, updateRequired: true }, 200, cors);
  }
  return null;
}

/** مسارات قديمة لم يعد Stable 0.0.232+ أو Debug المحدّث يعتمد عليها. */
function isRetiredLegacyEndpoint(path: string, method: string): boolean {
  if (method === 'POST' && (path === '/v1/source-latest' || path === '/v1/source-latest/claim')) return true;
  if (method === 'GET' && path === '/v1/updates/twins') return true;
  return false;
}

function jsonResponse(body: unknown, status: number, cors: Record<string, string>): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
      ...cors,
    },
  });
}

/**
 * يفحص الطلب قبل أي قراءة من D1 أو مصادقة.
 * يرجع Response فوريًا عند الرد على `/v1/version` أو الحظر (426/410) أو الرد الخفيف (0 D1)، أو null للمتابعة.
 */
export function evaluateVersionGate(
  path: string,
  request: Request,
  env: VersionGateEnv,
  cors: Record<string, string>,
): Response | null {
  const enforced = isVersionGateEnforced(env);

  if (path === '/v1/version' && request.method === 'GET') {
    return jsonResponse(
      {
        enforced,
        minStableVersion: activeMinVersionFor(env, 'stable', 'android'),
        minimums: {
          stable: {
            android: activeMinVersionFor(env, 'stable', 'android'),
            windows: activeMinVersionFor(env, 'stable', 'windows'),
            web: activeMinVersionFor(env, 'stable', 'web'),
          },
          debug: {
            android: activeMinVersionFor(env, 'debug', 'android'),
            windows: activeMinVersionFor(env, 'debug', 'windows'),
            web: activeMinVersionFor(env, 'debug', 'web'),
          },
        },
        updateUrl: UPDATE_URL,
        updateUrls: UPDATE_URLS,
      },
      200,
      cors,
    );
  }

  // مفتاح التراجع: عند التعطيل يمرّ كل شيء بلا تغيير.
  if (!enforced) return null;

  // مسار الصحة والمسارات عديمة الترويسات المخصصة (<img> /v1/media/*، WebSocket، إشعارات أندرويد) متاحة دائمًا.
  if (request.method === 'GET' && EXEMPT_GET_PATHS.has(path)) return null;
  if (isHeaderlessNativeOrBrowserPath(path, request.method)) return null;

  const channel = normalizeChannel(request.headers.get('x-vantara-channel'));
  const platform = normalizePlatform(request.headers.get('x-vantara-platform'));
  const min = activeMinVersionFor(env, channel, platform);

  if (min) {
    const client = parseVersion(request.headers.get('x-vantara-version'));
    const required = parseVersion(min)!;
    if (!client || compareVersion(client, required) < 0) {
      // السماح بالدخول الخفيف فقط حتى يتمكن المستخدم من فتح «الإعدادات ← تحديث التطبيق».
      if (isEntryPathForLegacyUpdate(path, request.method)) return null;
      // إيقاف الـPolling الصاخب بـ0 قراءات D1 دون إزعاج المستخدم بأخطاء شبكة.
      const stub = legacyZeroD1Stub(path, request.method, cors);
      if (stub) return stub;
      // بقية المسارات (/v1/sync، /v1/ops، إلخ) تُرفض بـ426 وبـ0 قراءات D1
      // (وتفتح شاشة التحديث الإجباري الأوبسيديان تلقائيًا في النسخ الحديثة).
      return jsonResponse(
        {
          error: 'update_required',
          minVersion: min,
          channel,
          platform,
          updateUrl: UPDATE_URLS[channel][platform],
        },
        426,
        cors,
      );
    }
  }

  // بعد التحقق من الإصدار الحديث: إيقاف المسارات القديمة المتقاعدة بلا أي استعلام D1.
  if (isRetiredLegacyEndpoint(path, request.method)) {
    return jsonResponse(
      {
        error: 'endpoint_retired',
        minVersion: min,
        channel,
        platform,
      },
      410,
      cors,
    );
  }

  return null;
}
