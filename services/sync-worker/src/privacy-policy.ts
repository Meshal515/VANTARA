/**
 * السياسة المركزية للخصوصية في VANTARA (BE-10).
 *
 * مصدر الحقيقة الوحيد لصلاحيات عرض بيانات حساب لصديق عبر جميع المسارات:
 *   - /v1/sync (Snapshot و Delta)
 *   - /v1/collections
 *   - /v1/presence
 *   - /v1/week
 *   - /v1/insights/:userId
 *   - /v1/stats/:userId
 *
 * القاعدة:
 *   - صاحب الحساب يرى ويُزامن بياناته كاملة دائمًا بين أجهزته.
 *   - وضع الخصوصية الشامل `privateAll: true` يتجاوز كل خيارات المشاركة الفردية
 *     دون مسحها، فتعود تلقائيًا كما كانت عند تعطيله.
 *   - أي بيانات خاصة تُمنع من الخادم أصلًا، وتُرسل إشارة `privacy_state` للأصدقاء
 *     لسحب ما سبق مزامنته على أجهزتهم دون مساس ببيانات صاحب الحساب.
 */

export const PRIVACY_SETTING_KEYS = new Set([
  'privateAll',
  'shareCurrent',
  'shareCompletions',
  'showRecentViews',
  'shareFavorites',
  'shareReadLater',
  'shareLibrary',
  'shareCollections',
  'shareTop',
  'shareActivity',
  'shareInsights',
  'shareInsightTime',
  'shareInsightProgress',
]);

export interface EffectivePrivacy {
  privateAll: boolean;
  incognito: boolean;
  shareCurrent: boolean;
  shareCompletions: boolean;
  showRecentViews: boolean;
  shareFavorites: boolean;
  shareReadLater: boolean;
  shareLibrary: boolean;
  shareCollections: boolean;
  shareTop: boolean;
  shareActivity: boolean;
  shareInsights: boolean;
  shareInsightTime: boolean;
  shareInsightProgress: boolean;
}

export function parseSettingsJson(raw: unknown): Record<string, unknown> {
  if (typeof raw === 'string' && raw !== '') {
    try {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return parsed as Record<string, unknown>;
      }
    } catch {
      return {};
    }
  } else if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
    return raw as Record<string, unknown>;
  }
  return {};
}

export function effectivePrivacy(raw: unknown, now = 0): EffectivePrivacy {
  const parsed = parseSettingsJson(raw);
  const incognitoUntil = Number(parsed['incognitoUntil'] ?? 0);
  const incognito = now > 0 && Number.isFinite(incognitoUntil) && incognitoUntil > now;
  const privateAll = parsed['privateAll'] === true;

  if (privateAll) {
    return {
      privateAll: true,
      incognito,
      shareCurrent: false,
      shareCompletions: false,
      showRecentViews: false,
      shareFavorites: false,
      shareReadLater: false,
      shareLibrary: false,
      shareCollections: false,
      shareTop: false,
      shareActivity: false,
      shareInsights: false,
      shareInsightTime: false,
      shareInsightProgress: false,
    };
  }

  const shareInsights = parsed['shareInsights'] === true;
  return {
    privateAll: false,
    incognito,
    shareCurrent: !incognito && parsed['shareCurrent'] !== false,
    shareCompletions: parsed['shareCompletions'] !== false,
    showRecentViews: parsed['showRecentViews'] !== false,
    shareFavorites: parsed['shareFavorites'] !== false,
    shareReadLater: parsed['shareReadLater'] !== false,
    shareLibrary: parsed['shareLibrary'] !== false,
    shareCollections: parsed['shareCollections'] !== false,
    shareTop: parsed['shareTop'] !== false,
    shareActivity: parsed['shareActivity'] !== false,
    shareInsights,
    shareInsightTime: shareInsights && parsed['shareInsightTime'] !== false,
    shareInsightProgress: shareInsights && parsed['shareInsightProgress'] !== false,
  };
}

export function canViewCollection(policy: EffectivePrivacy, kind: string): boolean {
  if (policy.privateAll) return false;
  switch (kind) {
    case 'top':
      return policy.shareTop;
    case 'favorite':
      return policy.shareFavorites && policy.shareCollections;
    case 'read_later':
      return policy.shareReadLater && policy.shareCollections;
    default:
      return policy.shareCollections;
  }
}

/**
 * استعلام SQL موحّد لتحديث `privacy_state` من `settings.data` بعد تطبيق الحقول الجديدة في نفس المعاملة.
 * يضمن استعادة الخيارات الفردية تلقائيًا فور تعطيل `privateAll`.
 */
export const SQL_UPSERT_PRIVACY_STATE = `
INSERT INTO privacy_state (
  user_id,
  private_all,
  share_current,
  share_completions,
  show_recent_views,
  share_favorites,
  share_read_later,
  share_library,
  share_collections,
  share_top,
  share_activity,
  rev
)
SELECT
  s.user_id,
  CASE WHEN COALESCE(json_extract(s.data, '$.privateAll'), 0) != 0 THEN 1 ELSE 0 END,
  CASE WHEN COALESCE(json_extract(s.data, '$.privateAll'), 0) != 0 THEN 0 WHEN COALESCE(json_extract(s.data, '$.shareCurrent'), 1) != 0 THEN 1 ELSE 0 END,
  CASE WHEN COALESCE(json_extract(s.data, '$.privateAll'), 0) != 0 THEN 0 WHEN COALESCE(json_extract(s.data, '$.shareCompletions'), 1) != 0 THEN 1 ELSE 0 END,
  CASE WHEN COALESCE(json_extract(s.data, '$.privateAll'), 0) != 0 THEN 0 WHEN COALESCE(json_extract(s.data, '$.showRecentViews'), 1) != 0 THEN 1 ELSE 0 END,
  CASE WHEN COALESCE(json_extract(s.data, '$.privateAll'), 0) != 0 THEN 0 WHEN COALESCE(json_extract(s.data, '$.shareFavorites'), 1) != 0 THEN 1 ELSE 0 END,
  CASE WHEN COALESCE(json_extract(s.data, '$.privateAll'), 0) != 0 THEN 0 WHEN COALESCE(json_extract(s.data, '$.shareReadLater'), 1) != 0 THEN 1 ELSE 0 END,
  CASE WHEN COALESCE(json_extract(s.data, '$.privateAll'), 0) != 0 THEN 0 WHEN COALESCE(json_extract(s.data, '$.shareLibrary'), 1) != 0 THEN 1 ELSE 0 END,
  CASE WHEN COALESCE(json_extract(s.data, '$.privateAll'), 0) != 0 THEN 0 WHEN COALESCE(json_extract(s.data, '$.shareCollections'), 1) != 0 THEN 1 ELSE 0 END,
  CASE WHEN COALESCE(json_extract(s.data, '$.privateAll'), 0) != 0 THEN 0 WHEN COALESCE(json_extract(s.data, '$.shareTop'), 1) != 0 THEN 1 ELSE 0 END,
  CASE WHEN COALESCE(json_extract(s.data, '$.privateAll'), 0) != 0 THEN 0 WHEN COALESCE(json_extract(s.data, '$.shareActivity'), 1) != 0 THEN 1 ELSE 0 END,
  ?
FROM settings s
WHERE s.user_id = ?
ON CONFLICT (user_id) DO UPDATE SET
  private_all = excluded.private_all,
  share_current = excluded.share_current,
  share_completions = excluded.share_completions,
  show_recent_views = excluded.show_recent_views,
  share_favorites = excluded.share_favorites,
  share_read_later = excluded.share_read_later,
  share_library = excluded.share_library,
  share_collections = excluded.share_collections,
  share_top = excluded.share_top,
  share_activity = excluded.share_activity,
  rev = excluded.rev`;

export const SQL_UPSERT_VIEW_PRIVACY_FROM_SETTINGS = `
INSERT INTO view_privacy (user_id, visible, rev)
SELECT
  s.user_id,
  CASE
    WHEN COALESCE(json_extract(s.data, '$.privateAll'), 0) != 0 THEN 0
    WHEN COALESCE(json_extract(s.data, '$.showRecentViews'), 1) != 0 THEN 1
    ELSE 0
  END,
  ?
FROM settings s
WHERE s.user_id = ?
ON CONFLICT (user_id) DO UPDATE SET visible = excluded.visible, rev = excluded.rev`;
