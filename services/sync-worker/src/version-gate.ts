/**
 * بوابة الحد الأدنى لإصدار Stable — تعمل قبل أي استعلام D1.
 *
 * - مفتاح التراجع للطوارئ: `MIN_STABLE_VERSION` في متغيرات الـWorker (فارغ أو `off` = معطّل).
 * - قناة `debug` معفاة دائمًا (`X-Vantara-Channel: debug`).
 * - مسارات التحقق من الإصدار والصحة (`/health` و`/v1/version`) متاحة دائمًا.
 * - عند التفعيل: تُحظر إصدارات Stable الأقدم من الحد (أو بدون ترويسة إصدار) بـ426
 *   قبل أي قراءة من D1، وتُوقف المسارات القديمة المتقاعدة بـ410.
 */

import type { Env } from './types.ts';

export const UPDATE_URL = 'https://github.com/Meshal515/VANTARA/releases/latest';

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

/** يرجع الحد الأدنى المفعّل، أو null عند تعطيله (مفتاح التراجع للطوارئ). */
export function activeMinStableVersion(env: Pick<Env, 'MIN_STABLE_VERSION'>): string | null {
  const raw = env.MIN_STABLE_VERSION?.trim();
  if (!raw || /^(0|off|false|disabled)$/i.test(raw)) return null;
  return parseVersion(raw) ? raw : null;
}

const EXEMPT_GET_PATHS = new Set(['/health', '/v1/version']);

/** مسارات قديمة لم يعد Stable 0.0.232+ يعتمد عليها (القراءة التاريخية لـmigrateLatest تبقى مفتوحة). */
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
 * يرجع Response فوريًا عند الرد على `/v1/version` أو الحظر (426/410)، أو null للمتابعة.
 */
export function evaluateVersionGate(
  path: string,
  request: Request,
  env: Pick<Env, 'MIN_STABLE_VERSION'>,
  cors: Record<string, string>,
): Response | null {
  const min = activeMinStableVersion(env);

  if (path === '/v1/version' && request.method === 'GET') {
    return jsonResponse(
      {
        minStableVersion: min,
        enforced: Boolean(min),
        updateUrl: UPDATE_URL,
      },
      200,
      cors,
    );
  }

  // مفتاح التراجع: عند تعطيل MIN_STABLE_VERSION يمرّ كل شيء بلا تغيير.
  if (!min) return null;

  // مسار الصحة يبقى متاحًا دائمًا.
  if (request.method === 'GET' && EXEMPT_GET_PATHS.has(path)) return null;

  // قناة Debug لا تُحظر أبدًا بسياسة قطع Stable.
  const channel = (request.headers.get('x-vantara-channel') ?? '').trim().toLowerCase();
  if (channel === 'debug') return null;

  const client = parseVersion(request.headers.get('x-vantara-version'));
  const required = parseVersion(min)!;
  if (!client || compareVersion(client, required) < 0) {
    return jsonResponse(
      {
        error: 'update_required',
        minVersion: min,
        channel: 'stable',
        updateUrl: UPDATE_URL,
      },
      426,
      cors,
    );
  }

  // بعد التحقق من إصدار Stable الحديث: إيقاف المسارات القديمة المتقاعدة بلا أي استعلام D1.
  if (isRetiredLegacyEndpoint(path, request.method)) {
    return jsonResponse(
      {
        error: 'endpoint_retired',
        minVersion: min,
      },
      410,
      cors,
    );
  }

  return null;
}
