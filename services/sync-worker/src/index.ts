import { handleTranslateTextBatch } from './translation-batch.ts';
/**
 * VANTARA sync worker.
 *
 * نطاقه: الطبقة الاجتماعية والتقدم والإحصائيات لأعضاء الخادم (حتى عشرة)، وذاكرة
 * الترجمة (`translate.ts`: نص ومناطق لا صور). صور الفصول وكاشها وكوكيز
 * المصادر تبقى على الهاتف؛ الصفحة تمرّ من هنا فقط حين تُطلب ترجمتها.
 *
 * القواعد الحاكمة مُختبرة في `@vantara/domain/sync`، وهذا الملف يطبّقها على
 * D1 ولا يعيد كتابتها. حيث يفرض SQL القاعدة بنفسه (MAX للتقدم، جمع للوقت)
 * تُستدعى دالة المجال للتحقق من المدخل، وتعليق يربط الاثنين.
 */

import { handleSourceReportGet, handleSourceReportPost } from './source-reports.ts';
import { handleCinemaOverviews, type CinemaEnv } from './cinema.ts';
import { handleUpdatesList, handleUpdatesObserve, handleUpdatesTwins, type UpdatesEnv } from './updates.ts';
import { handleBackupGet, handleBackupPut, handleBackupEventsPost, handleSignalsGet, handleSignalsPost, INTERNAL_DEVICE_HEADER } from './latest-threads.ts';
import { handleTranslateCached, handleTranslateGlossary, handleTranslateLearn, handleTranslateUsage, handleTranslatePage, handleTranslateText } from './translate.ts';
import { translationAccess } from './translation-key.ts';
import { handleTranslateLook } from './translation-stream.ts';
import {
  PRIVACY_SETTING_KEYS,
  SQL_UPSERT_PRIVACY_STATE,
  SQL_UPSERT_VIEW_PRIVACY_FROM_SETTINGS,
  canViewCollection,
  effectivePrivacy,
  insightsFor,
} from './privacy-policy.ts';
import {
  SYNC_PROTOCOL,
  clampUsageCredit,
  dedupeOps,
  isCompletedRead,
  mergeProgress,
  collectionView,
  isCollectionKind,
  needsFullResync,
  nextDeltaCursor,
  type DeltaPage,
  notificationId,
  notificationTargets,
  majlisAudience,
  hiddenToken,
  isMajlisReaction,
  isMajlisTarget,
  sniffImageType,
  sniffAudioType,
  isMediaHash,
  MAX_MEDIA_BYTES,
  MAX_MEDIA_BYTES_PER_USER,
  isRecommendationState,
  isRecommendationIntent,
  socialLinkFor,
  isSpoiler,
  fanoutBody,
  ownerOf,
  readStats,
  redactForViewers,
  statusFor,
  stripImmutable,
  summariseWeek,
  weekEnding,
  CORRELATION_HEADER,
  correlationIdFrom,
  frameLinkFor,
  normalizeFramePages,
} from '@vantara/domain';

import type { CollectionRow, WorkDescriptor } from '@vantara/domain';

import type { D1PreparedStatement, Env, ExecutionContext } from './types.ts';
import { ifMissing, unavailableResponse } from './db-errors.ts';
import { ownerOpsAwaitingPassword } from './owner-proof.ts';
import { CONVERSATION_TABLES, conversationRoute, conversationScope, conversationStatements, unsettledMessages } from './conversations.ts';
import { bearerFrom, verifyToken } from './session.ts';
import { forgetNotifyDevice, markNotifySeen, notifyOwner, pendingNotifications, registerNotifyDevice } from './notify-device.ts';

const JSON_HEADERS = { 'content-type': 'application/json; charset=utf-8' };

/**
 * أصول العميل.
 *
 * Capacitor يقدّم الواجهة من `https://localhost` على أندرويد، وPages من نطاقه.
 * بلا هذه القائمة يفشل كل طلب من الـAPK بخطأ CORS يبدو كانقطاع شبكة.
 */
const DEFAULT_ORIGINS = [
  'https://localhost',
  'capacitor://localhost',
  // ويندوز (Electron): أصل الواجهة. بدونه لا يعمل ويندوز على خادم بديل يشغّله المستخدم (خطة Cloudflare الاختيارية)
  'vantara://app',
  'https://vantara-bcf.pages.dev',
  'http://localhost:4173',
  'http://localhost:5173',
];

function corsHeaders(request: Request, env: Env): Record<string, string> {
  const origin = request.headers.get('origin');
  const allowed = [
    ...DEFAULT_ORIGINS,
    ...(env.ALLOWED_ORIGINS?.split(',').map((value) => value.trim()).filter(Boolean) ?? []),
  ];
  if (!origin || !allowed.includes(origin)) return {};
  return {
    'access-control-allow-origin': origin,
    'access-control-allow-headers':
      'authorization, content-type, x-vantara-platform, x-vantara-channel, x-vantara-version, x-vantara-server-member, x-vantara-request-secret, x-vantara-bootstrap-secret',
    'access-control-allow-methods': 'GET, POST, PATCH, DELETE, OPTIONS',
    'access-control-max-age': '86400',
    vary: 'origin',
  };
}

function json(body: unknown, init: ResponseInit = {}, extra: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    ...init,
    headers: { ...JSON_HEADERS, ...extra, ...(init.headers ?? {}) },
  });
}

// ───────────────────────────── العدّاد ─────────────────────────────

async function currentRev(env: Env): Promise<number> {
  const row = await env.DB.prepare('SELECT rev FROM sync_state WHERE id = 1').first<{ rev: number }>();
  return row?.rev ?? 0;
}

class DuplicateOpConflict extends Error {
  constructor() {
    super('duplicate_op_conflict');
    this.name = 'DuplicateOpConflict';
  }
}

/**
 * يثبت revision + op_id + الأثر في معاملة D1 واحدة.
 *
 * نقرأ الرقم المتوقع خارج المعاملة، ثم يتحقق الحارس داخل batch أنه ما زال كما
 * قرأناه وأن لا عملية من هذه طُبّقت. إن اختل شرط يكتب الحارس صفًا مرفوضًا فيفجّر
 * CHECK الدفعة كلها، ونحاول من جديد. لذلك لا يمكن لـpull أن يرى revision قبل
 * الصفوف التابعة له، ولا يمكن لطلبين متزامنين بنفس op_id أن يطبقا الأثر مرتين.
 *
 * الحارس لا يكتب شيئًا حين ينجح: كان كل حفظ يكتب 8 صفوف حراسة (صف يُحذف، ورمز كاتب
 * يُمحى، وسجل op_claims الذي يكرر applied_ops) من حصة الكتابة اليومية. D1 ينفّذ الدفعة
 * معاملة واحدة متسلسلة، فلا كاتب بين الحارس وتقديم الرقم.
 *
 * كل من يمرّر opIds يجب أن يُدخلها في applied_ops ضمن الأثر.
 */
export async function commitAtNextRevision(
  env: Env,
  now: number,
  opIds: readonly string[],
  buildEffects: (rev: number) => D1PreparedStatement[],
): Promise<number> {
  const ids = JSON.stringify(opIds);
  for (let attempt = 0; attempt < 8; attempt += 1) {
    const expected = await currentRev(env);
    const rev = expected + 1;
    const effects = buildEffects(rev);

    const statements: D1PreparedStatement[] = [
      env.DB.prepare(
        `INSERT INTO sync_tx_guard (token, ok)
         SELECT ?, 0
          WHERE NOT EXISTS (SELECT 1 FROM sync_state WHERE id = 1 AND rev = ?)
             OR EXISTS (SELECT 1 FROM applied_ops WHERE op_id IN (SELECT value FROM json_each(?)))`,
      ).bind(crypto.randomUUID(), expected, ids),
      env.DB.prepare('UPDATE sync_state SET rev = ? WHERE id = 1 AND rev = ?').bind(rev, expected),
      ...effects,
    ];

    try {
      await env.DB.batch(statements);
      return rev;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (!message.includes('sync_tx_guard_ok')) throw error;
      const applied = opIds.length
        ? await env.DB.prepare('SELECT 1 AS hit FROM applied_ops WHERE op_id IN (SELECT value FROM json_each(?)) LIMIT 1').bind(ids).first()
        : null;
      if (applied) throw new DuplicateOpConflict();
    }
  }
  throw new Error('sync_revision_contention');
}

/** `incognitoUntil` من إعدادات المالك نفسه. قيمة فاسدة تعني «ليس مخفيًا». */
function incognitoUntilFrom(raw: unknown): number {
  if (typeof raw !== 'string' || raw === '') return 0;
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const until = parsed['incognitoUntil'];
    return typeof until === 'number' && Number.isFinite(until) ? until : 0;
  } catch {
    return 0;
  }
}

/**
 * الخصوصية من `settings.data`. الافتراضي مشاركة: الغرض أن يعرف الأصدقاء ما
 * يقرأه بعضهم، والإخفاء اختيار صريح.
 *   - shareCurrent: عرض العمل الذي أقرأه/أشاهده الآن (ما يراه الآخرون عني)
 *   - shareCompletions: إظهار إنهاء الفصول والحلقات (ما يراه الآخرون عني)
 *   - showRecentViews: نشر سجلّ آخر المشاهدات في الملف (مستقل عن الحضور والنشاط)
 * أما «نشاط القراءة لدي» فمصفاة المشاهد نفسه، لا تمسّ الخادم.
 */
export function privacyFrom(raw: unknown): { shareCurrent: boolean; shareCompletions: boolean; showRecentViews: boolean } {
  const p = effectivePrivacy(raw);
  return { shareCurrent: p.shareCurrent, shareCompletions: p.shareCompletions, showRecentViews: p.showRecentViews };
}
/** شرط SQL: صاحب الحساب أخفى عمله الحالي أو فعّل الخصوصية الشاملة أو وضع التخفي. قيمة واحدة: user_id. */
const sqlHidesCurrent = (now: number): string =>
  `EXISTS (SELECT 1 FROM settings WHERE user_id = ? AND (COALESCE(json_extract(data, '$.privateAll'), 0) != 0 OR COALESCE(json_extract(data, '$.shareCurrent'), 1) = 0 OR COALESCE(json_extract(data, '$.incognitoUntil'), 0) > ${Math.trunc(now)}))`;
/** شرط SQL: صاحب الحساب يشارك إنهاء الفصول والحلقات. قيمة واحدة: user_id. */
const SQL_SHARES_COMPLETIONS =
  "NOT EXISTS (SELECT 1 FROM settings WHERE user_id = ? AND (COALESCE(json_extract(data, '$.privateAll'), 0) != 0 OR COALESCE(json_extract(data, '$.shareCompletions'), 1) = 0 OR COALESCE(json_extract(data, '$.shareActivity'), 1) = 0))";
const SQL_SHARES_HISTORY =
  "NOT EXISTS (SELECT 1 FROM settings WHERE user_id = ? AND (COALESCE(json_extract(data, '$.privateAll'), 0) != 0 OR COALESCE(json_extract(data, '$.showRecentViews'), 1) = 0))";
/** مهلة آخر المشاهدات لمن أخفى عمله الحالي. */
export const SOCIAL_GRACE_MS = 60 * 60 * 1000;

// ───────────────────────────── الحسابات ─────────────────────────────

interface AccountRow {
  user_id: string;
  username: string;
  display_name: string | null;
  avatar_key: string | null;
  banner_key: string | null;
  accent: string | null;
  status: string;
  beat_at: number;
  settings_data: string | null;
  pin_digits: number | null;
  has_password?: number | null;
}

/**
 * ما تحتاجه شاشة اختيار الحساب، قبل أي جلسة.
 *
 * تُرجع الحالة الحيّة أيضًا: الشاشة تعرض قفلًا و«متصل الآن» على حساب يجلس فيه
 * أحد. القفل إعلام لا حاجز — لا كلمة مرور تُفحص، والدخول يبقى لمسة واحدة.
 */
async function handleAccounts(env: Env, now: number): Promise<Response> {
  const { results } = await env.DB.prepare(
    `SELECT a.user_id, a.username,
            p.display_name, p.avatar_key, p.banner_key, p.accent,
            pr.status, pr.beat_at, s.data AS settings_data, pin.digits AS pin_digits,
            CASE WHEN pw.user_id IS NOT NULL THEN 1 ELSE 0 END AS has_password
       FROM accounts a
       LEFT JOIN profiles p USING (user_id)
       LEFT JOIN presence pr USING (user_id)
       LEFT JOIN settings s USING (user_id)
       LEFT JOIN account_pins pin USING (user_id)
       LEFT JOIN account_passwords pw USING (user_id)
      WHERE a.lifecycle = 'ACTIVE' AND a.suspended_at IS NULL
      ORDER BY a.created_at, a.username`,
  ).all<AccountRow>();

  return json({
    protocol: SYNC_PROTOCOL,
    content: results.map((row) => {
      const ago = now - (row.beat_at ?? 0);
      // نفس قاعدة الحجب المستخدمة في مسار الحضور: حالتان مختلفتان لنفس
      // المستخدم على شاشتين تعني أن الإخفاء يعمل في مكان ولا يعمل في آخر
      const { status } = redactForViewers(
        {
          userId: row.user_id,
          username: row.username,
          status: statusFor(ago, { reading: row.status === 'READING' }),
        },
        { incognito: incognitoUntilFrom(row.settings_data) > now },
      );
      return {
        userId: row.user_id,
        username: row.username,
        displayName: row.display_name ?? row.username,
        avatarKey: row.avatar_key,
        bannerKey: row.banner_key,
        accent: row.accent,
        status,
        // القفل: أحد جالس في هذا الحساب الآن
        active: status !== 'OFFLINE',
        lastSeenAt: row.beat_at || null,
        // الـPIN نفسه لا يخرج أبدًا: فقط «عليه PIN» وطوله، لرسم لوحة الأرقام
        pinDigits: row.pin_digits ?? null,
        hasPassword: Boolean(row.has_password),
      };
    }),
    // سقف المجموعة: الشاشة تخفي «+» عند الامتلاء، والخادم يرفض الحادي عشر وحده
    limit: 10,
  });
}

// ───────────────────────────── السحب ─────────────────────────────

/**
 * هل يصل نشاط هذا الشخص إلى غيره؟ الفعل يتبع القسم الذي وقع فيه: إضافة إلى المكتبة تتبع قسم المكتبة، والمفضلة قسمها،
 * والإنهاء خياره. بحث واحد بالمفتاح الأساسي لكل صف.
 */
const activityShared = (row: string) =>
  `COALESCE((SELECT CASE WHEN p.private_all <> 0 OR p.share_activity = 0 THEN 0 ELSE CASE ${row}.verb` +
  ` WHEN 'LIBRARY_ADD' THEN p.share_library` +
  ` WHEN 'FAVORITED' THEN MIN(p.share_favorites, p.share_collections)` +
  ` WHEN 'CHAPTER_DONE' THEN p.share_completions WHEN 'EPISODE_DONE' THEN p.share_completions ELSE 1 END END` +
  ` FROM privacy_state p WHERE p.user_id = ${row}.actor_id), 1) <> 0`;

/**
 * مما كُتب بعد دخول المشاهد الخادم (بعلامة `?` واحدة: هو). مجلس الخادم يبدأ عند كل عضو من يوم دخوله، والعضو القائم
 * قبل الهجرة 0078 بدايته صفر فيبقى له ما كان عنده. حساب غير موجود لا يرى شيئًا.
 */
const sinceJoined = (born: string) => `${born} >= COALESCE((SELECT room_since_rev FROM accounts WHERE user_id = ?), 9007199254740991)`;

/**
 * من يرى هدفًا في المجلس. شرطٌ واحد يُستعمل في مكانين: نطاق السحب (فلا يصل
 * التفاعل لمن لا يرى هدفه) وكتابة التفاعل (فلا يتفاعل أحد مع ما لا يراه).
 * القيم بالترتيب: المشاهد، المشاهد، رمز إخفائه — لكل نوع.
 */
const MAJLIS_VISIBLE: Record<'msg' | 'frame' | 'rec' | 'activity', { table: string; cond: string }> = {
  msg: { table: 'majlis_messages', cond: `v.deleted = 0 AND ${sinceJoined('v.born_rev')}` },
  frame: { table: 'frames', cond: `(v.from_id = ? OR v.to_id = ? OR (v.audience = 'MAJLIS' AND instr(v.hidden_json, ?) = 0)) AND ${sinceJoined('v.born_rev')}` },
  rec: { table: 'recommendations', cond: `(v.from_id = ? OR v.to_id = ? OR ((v.to_id IS NULL OR v.audience = 'MAJLIS') AND instr(v.hidden_json, ?) = 0)) AND ${sinceJoined('v.born_rev')}` },
  activity: { table: 'activity', cond: `(v.actor_id = ? OR ((v.target_user_id IS NULL OR v.target_user_id = ?) AND v.social_at IS NULL AND ${activityShared('v')})) AND (v.verb <> 'RECOMMENDATION' OR ${sinceJoined('v.born_rev')})` },
};
/**
 * الهدف `idExpr` مرئي للمشاهد: بحث بالمفتاح الأساسي لهدف واحد. صيغة `id IN (SELECT id FROM frames WHERE …)`
 * كانت تمشي على كل الفريمات والتوصيات في كل سحب فيه تغيير وكل تفاعل، والجدولان لا يصغران أبدًا.
 */
const majlisVisible = (kind: 'msg' | 'frame' | 'rec' | 'activity', idExpr: string) =>
  `EXISTS (SELECT 1 FROM ${MAJLIS_VISIBLE[kind].table} v WHERE v.id = ${idExpr} AND (${MAJLIS_VISIBLE[kind].cond}))`;
/** أطول معرّف إشعار يُنشأ؛ وكل من يقرأ المعرّف أو يكتبه يلتزم به. */
const NOTIFICATION_ID_MAX = 250;

const MAJLIS_OWNER: Record<'msg' | 'frame' | 'rec' | 'activity', string> = {
  msg: 'SELECT sender_id AS owner FROM majlis_messages WHERE id = ?',
  frame: 'SELECT from_id AS owner FROM frames WHERE id = ?',
  rec: 'SELECT from_id AS owner FROM recommendations WHERE id = ?',
  activity: 'SELECT actor_id AS owner FROM activity WHERE id = ?',
};
/** قيم شرط الرؤية بترتيب علامات `?` فيه. */
const majlisViewerValues = (kind: 'msg' | 'frame' | 'rec' | 'activity', userId: string) =>
  kind === 'msg' ? [userId] : kind === 'activity' ? [userId, userId, userId] : [userId, userId, hiddenToken(userId), userId];

/**
 * ما يدعمه هذا الخادم من عمليات أُضيفت بعد عملاء قائمين. العميل لا يرسل عملية جديدة حتى يراها هنا: خادم أقدم
 * كان سيعزلها («not_settled») فتضيع، والعميل يبقى على سلوكه المحلي حتى يُحدَّث الخادم.
 */
const SYNC_FEATURES = ['position.set', 'report.send', 'private-sections', 'majlis-image', 'conversations'] as const;

/** جداول سجل الفروقات وأعمدتها. الحضور غائب بقصد: لا يلمس rev. */
const DELTA_TABLES = [
  ['accounts', 'user_id, username, created_at, rev, badge, lifecycle, purge_after'],
  ['profiles', 'user_id, display_name, avatar_key, banner_key, bio, accent, background_color, background_gradient, background_angle, card_color, rev'],
  ['library', 'user_id, series_ref, series_title, cover_url, source_id, added_at, removed, rev'],
  [
    'frames',
    'id, from_id, to_id, source_id, series_title, chapter_label, cover_url, work_json, chapter_json, pages_json, message, created_at, rev, audience, hidden_json, broadcast, removed',
  ],
  // `owner_synced` يسافر مع الصف: العميل يجب أن يعرف أن هذه القيمة لم يرها
  // مالك التقدم بعد، فيصالحها بدل أن يعرضها كحقيقة نهائية
  ['progress', 'user_id, chapter_key, series_ref, page, ratio, updated_at, rev, owner_synced'],
  ['chapter_marks', 'user_id, chapter_key, series_ref, read, updated_at, rev'],
  // موضع التوقف داخل الحلقة/الفيلم (ANX1): جدول مستقل عن تقدم المانجا، والأحدث يفوز
  ['playback_positions', 'user_id, media_key, series_ref, position_ms, duration_ms, watched_at, rev'],
  ['chapter_reads', 'user_id, chapter_key, series_ref, chapter_number, read_count, first_read_at, last_read_at, rev'],
  ['usage_daily', 'user_id, day, active_ms, rev'],
  ['collections', 'user_id, kind, series_ref, member, position, updated_at, rev'],
  ['completions', 'user_id, series_ref, member, updated_at, rev'],
  // وصف العمل مرة واحدة لكل عمل لا لكل مستخدم: الأصدقاء الثلاثة يرون نفس
  // الأعمال، وبلا هذا الجدول تعرض شاشة المفضلة معرّفًا خامًا
  ['works', 'series_ref, title, cover_url, source_id, updated_at, rev, editions_json'],
  ['ratings', 'user_id, series_ref, score, updated_at, rev'],
  ['comments', 'id, author_id, series_ref, chapter_ref, parent_id, body, spoiler, created_at, deleted, rev'],
  ['reactions', 'comment_id, user_id, emoji, active, rev'],
  ['recommendations', 'id, from_id, to_id, series_ref, series_title, cover_url, message, state, created_at, rev, audience, hidden_json, chapter_label, chapter_number, removed'],
  ['majlis_reactions', 'target_kind, target_id, user_id, emoji, updated_at, rev'],
  ['majlis_receipts', 'target_kind, target_id, user_id, delivered_at, seen_at, rev'],
  // سجلّ المالك خاص. النسخة الاجتماعية في جدول مستقل وقابلة للسحب.
  ['work_views', 'user_id, series_ref, series_title, cover_url, chapter_label, chapter_number, viewed_at, removed, rev, social_at'],
  ['public_work_views', 'user_id, series_ref, series_title, cover_url, chapter_label, chapter_number, viewed_at, removed, rev, social_at'],
  ['view_privacy', 'user_id, visible, rev'],
  ['privacy_state', 'user_id, private_all, share_current, share_completions, show_recent_views, share_favorites, share_read_later, share_library, share_collections, share_top, share_activity, rev'],
  ['recommendation_recipients', 'recommendation_id, user_id, state, intent, responded_at, rev'],
  // `seen` يسافر مع الصف: بلا «عُرض» يتكرر التنبيه الجانبي عند كل مزامنة،
  // أو يُعتبر العرضُ قراءةً فيختفي غير المقروء بلا أن يفتحه أحد
  ['notifications', 'id, user_id, kind, actor_id, series_ref, body, meta, link, read, seen, created_at, rev'],
  ['activity', 'id, actor_id, verb, series_ref, target_user_id, link, payload, created_at, rev, removed, social_at'],
  ['activity_receipts', 'event_id, user_id, delivered_at, seen_at, rev'],
  ['settings', 'user_id, data, rev'],
  // المجلس محادثة: الرسائل لكل الأعضاء، و«إخفاء لدي» لصاحبه
  ['majlis_messages', 'id, sender_id, kind, body, reply_to, ref, media_key, meta_json, created_at, deleted, deleted_by, rev'],
  ['majlis_hidden', 'user_id, target, hidden_at, rev'],
  ['majlis_meta', 'id, name, avatar_key, updated_by, updated_at, rev'],
  ['majlis_reads', 'user_id, read_at, rev'],
  ['majlis_message_receipts', 'message_id, user_id, seen_at, rev'],
  // بطاقة دعوة Together: للمضيف ومن دُعي فقط
  ['together_invites', 'code, host_id, invitees_json, mode, kind, media_json, created_at, rev'],
  // «حذف العمل»: الأرشيف للمالك وحده، والبصمات (بلا اسم ولا غلاف) لكل جهاز ليخفي العمل
  ['removed_works', 'key, kind, title, cover, keys_json, removed_at, active, rev'],
  ['removed_work_tokens', 'token, active, rev'],
  ...CONVERSATION_TABLES,
] as const;

/** سقف الدفعة لكل جدول. دفعة ضخمة تتجاوز حد زمن الـWorker وتفشل كلها. */
const PAGE_SIZE = 500;
/** سحب جهاز بعيد: أول نافذة أرقام، وما يكفي رد واحد من الصفوف، وأقصى جولات قاعدة في الطلب. */
const CATCH_UP_SPAN = 250;
const CATCH_UP_ROWS = 4_000;
const CATCH_UP_ROUNDS = 10;

/**
 * الفروقات منذ cursor.
 *
 * كل الجداول في `batch` واحد: D1 تنفّذه كمعاملة واحدة، فاللقطة متسقة. قراءة
 * كل جدول بطلب منفصل تسمح بكتابة بينها، فيرى العميل تعليقًا بلا صاحبه.
 */
/**
 * ينشر ما حلّ وقته من المعلّق (مهلة الساعة). يُستدعى مع كل سحب ونبضة: الوقت
 * يُقرأ من الخادم لا من مؤقت في جهاز، فينشر مهما أُغلق التطبيق أو أُعيد
 * تشغيل الخادم. rev جديد = يصل كل جهاز فاتته لحظة الكتابة الأولى.
 */
const publishDueCheckedAt = new WeakMap<object, number>();
const PUBLISH_DUE_THROTTLE_MS = 30_000;

export async function publishDue(env: Env, now: number, { force = false } = {}): Promise<number> {
  if (!force) {
    const last = publishDueCheckedAt.get(env.DB) ?? 0;
    if (last > 0 && now - last < PUBLISH_DUE_THROTTLE_MS) return 0;
  }
  publishDueCheckedAt.set(env.DB, now);
  const due = await env.DB.prepare(
    `SELECT EXISTS (SELECT 1 FROM public_work_views WHERE social_at > 0 AND social_at <= ?)
         OR EXISTS (SELECT 1 FROM activity WHERE social_at > 0 AND social_at <= ?) AS due`,
  )
    .bind(now, now)
    .first<{ due: number }>();
  if (!due?.due) return 0;
  return commitAtNextRevision(env, now, [], (rev) => [
    // وصف العمل يُكتب الآن (أُجّل مع المشاهدة كي لا يكشفها جدول الأعمال)
    env.DB.prepare(
      `INSERT INTO works (series_ref, title, cover_url, source_id, updated_at, rev)
       SELECT series_ref, series_title, cover_url, NULL, ?, ?
         FROM public_work_views
        WHERE social_at > 0 AND social_at <= ? AND removed = 0 AND (series_title IS NOT NULL OR cover_url IS NOT NULL)
       ON CONFLICT (series_ref) DO UPDATE SET
         title = COALESCE(works.title, excluded.title),
         cover_url = COALESCE(works.cover_url, excluded.cover_url),
         rev = excluded.rev`,
    ).bind(now, rev, now),
    env.DB.prepare('UPDATE public_work_views SET social_at = NULL, published = 1, rev = ? WHERE social_at > 0 AND social_at <= ?').bind(rev, now),
    env.DB.prepare('UPDATE activity SET social_at = NULL, rev = ? WHERE social_at > 0 AND social_at <= ?').bind(rev, now),
  ]);
}

/** ينقل المنشور القديم إلى الإسقاط الاجتماعي مرة واحدة بعد ترقية Worker. */
const backfilledDbs = new WeakSet<object>();
async function ensurePublicViewBackfill(env: Env): Promise<void> {
  if (backfilledDbs.has(env.DB)) return;
  const state = await env.DB.prepare('SELECT migrated FROM view_projection_meta WHERE id = 1').first<{ migrated: number }>();
  if (state?.migrated) {
    backfilledDbs.add(env.DB);
    return;
  }
  await env.DB.batch([
    env.DB.prepare(
      `INSERT OR IGNORE INTO public_work_views
         (user_id, series_ref, series_title, cover_url, chapter_label, chapter_number, viewed_at, removed, rev, social_at, published)
       SELECT w.user_id, w.series_ref, w.series_title, w.cover_url, w.chapter_label, w.chapter_number,
              w.viewed_at, 0, w.rev, w.social_at, w.published
         FROM work_views w LEFT JOIN settings s ON s.user_id = w.user_id
        WHERE w.removed = 0 AND (w.social_at IS NULL OR w.social_at > 0)
          AND COALESCE(json_extract(s.data, '$.showRecentViews'), 1) != 0
          AND NOT EXISTS (SELECT 1 FROM view_privacy p WHERE p.user_id = w.user_id)`,
    ),
    env.DB.prepare('INSERT OR REPLACE INTO view_projection_meta (id, migrated) VALUES (1, 1)'),
  ]);
  backfilledDbs.add(env.DB);
}

/**
 * مالك المجلس: مالك الخادم من `server_bootstrap` (تأسيس أو تبنٍّ)، ثم `VANTARA_OWNERS` إعدادًا
 * انتقاليًا. لا مالك مكتوب في الكود، ولا يُستنتج من أكثر من استعمل الترجمة. الشارة تُكتب في `accounts.badge` من هنا وحده، وكل
 * صلاحية (حذف رسالة غيرك، اسم المجلس) تُقرأ منها في SQL — العميل لا يقرّر.
 */
const ownerBadgeCheckedAt = new WeakMap<object, { at: number; owners: string }>();
const OWNER_BADGE_CACHE_MS = 5 * 60_000;

export async function ensureOwnerBadge(env: Env, now: number, { force = false } = {}): Promise<void> {
  // خادم شخصي: مالكه من سجل تأسيسه وحده، لا من إعداد عام أو قيمة في الكود
  const boot = await env.DB.prepare('SELECT owner_user_id FROM server_bootstrap WHERE id = 1')
    .first<{ owner_user_id: string }>()
    .catch(ifMissing);
  // خادم أُنشئ قبل التأسيس ولم يُتبنَّ بعد ولا إعداد له: لا تُلمس الشارات (لا مالك يُفترض من الكود).
  const ownersKey = boot?.owner_user_id || env.VANTARA_OWNERS || '';
  if (!ownersKey) return;
  if (!force) {
    const cached = ownerBadgeCheckedAt.get(env.DB);
    if (cached && cached.owners === ownersKey && now - cached.at < OWNER_BADGE_CACHE_MS) return;
  }
  const accounts = await env.DB.prepare("SELECT user_id, username, badge FROM accounts WHERE lifecycle != 'DELETED'").all<{ user_id: string; username: string; badge: string | null }>();
  const list = ownersKey.split(',').map((v) => v.trim().toLowerCase()).filter(Boolean);
  const owners = new Set(accounts.results.filter((a) => list.includes(a.user_id.toLowerCase()) || list.includes(a.username.toLowerCase())).map((a) => a.user_id));
  const wrong = accounts.results.filter((a) => (a.badge === 'owner') !== owners.has(a.user_id));
  ownerBadgeCheckedAt.set(env.DB, { at: now, owners: ownersKey });
  if (!wrong.length) return;
  await commitAtNextRevision(env, now, [], (rev) =>
    wrong.map((a) =>
      env.DB.prepare('UPDATE accounts SET badge = ?, rev = ? WHERE user_id = ?').bind(owners.has(a.user_id) ? 'owner' : null, rev, a.user_id),
    ),
  );
}

async function handleSync(url: URL, env: Env, userId: string, now = Date.now()): Promise<Response> {
  await ensurePublicViewBackfill(env);
  await publishDue(env, now);
  const since = Number(url.searchParams.get('since') ?? '0');
  const cursor = Number.isFinite(since) && since > 0 ? Math.floor(since) : 0;
  // The initial full pull includes migrated rev=0 records. If that page is
  // truncated at rev=0, its next page must be able to ask for rev>0 without
  // replaying rev=0 forever. This opt-in flag does not change old clients.
  const afterZero = cursor === 0 && url.searchParams.get('afterZero') === '1';
  const lowerRev = cursor === 0 && !afterZero ? -1 : cursor;
  const serverRev = await currentRev(env);

  // D1 مُستعادة من نسخة احتياطية: بلا هذا الفحص لا يرى العميل جديدًا أبدًا
  if (needsFullResync(cursor, serverRev)) {
    return json({ protocol: SYNC_PROTOCOL, features: SYNC_FEATURES, reset: true, cursor: 0, serverRev, changes: {} });
  }

  // No table can have rows with rev > serverRev; short-circuit idle polls
  // instead of executing 27+ delta queries or scanning accounts.
  if (cursor > 0 && cursor === serverRev) {
    const emptyChanges: Record<string, unknown[]> = {};
    for (const [table] of DELTA_TABLES) emptyChanges[table] = [];
    return json({
      protocol: SYNC_PROTOCOL,
      features: SYNC_FEATURES,
      reset: false,
      cursor: serverRev,
      serverRev,
      more: false,
      changes: emptyChanges,
    });
  }

  await ensureOwnerBadge(env, now);
  // الفروقات نفسها حدّ أمان، لا مجرد transport. الصف الذي لا يحتاجه
  // هذا الحساب لا يصل إلى مرآته المحلية أصلًا؛ إخفاؤه في الواجهة بعد التنزيل
  // يعني أن البيانات كُشفت بالفعل.
  const deltaScope = (table: string): { sql: string; values: Array<string | number> } => {
    const conversation = conversationScope(table, userId);
    if (conversation) return conversation;
    switch (table) {
      // رسائل المجلس وإيصالاتها من يوم دخول العضو
      case 'majlis_messages':
        return { sql: ` AND ${sinceJoined('majlis_messages.born_rev')}`, values: [userId] };
      case 'majlis_message_receipts':
        return { sql: ` AND EXISTS (SELECT 1 FROM majlis_messages m WHERE m.id = majlis_message_receipts.message_id AND ${sinceJoined('m.born_rev')})`, values: [userId] };
      // المكتبة والقوائم ليست هنا بقصد: ملف صديقك يعرض ما يقرؤه ويؤجله وأكمله
      // `chapter_reads` لصاحبه: لا واجهة تعرضه لغيره (أُلغي سجل القراءة)، وكان
      // يكشف العمل الحالي لحظيًّا لمن أخفاه. الأرقام للأصدقاء من /v1/stats
      case 'progress':
      case 'playback_positions':
      case 'chapter_marks':
      case 'chapter_reads':
      case 'usage_daily':
      case 'majlis_hidden':
      case 'settings':
      case 'notifications':
        return { sql: ' AND user_id = ?', values: [userId] };

      // المالك وحده يستلم صفوفه الخاصة حتى عندما يخفي الملف عن الكل.
      case 'work_views':
        return { sql: ' AND user_id = ?', values: [userId] };
      // سجل اجتماعي مستقل؛ إطفاء الخيار يوقفه على الخادم، بما فيه السحب الكامل.
      case 'public_work_views':
        return {
          sql:
            // `+` يمنع فهرس social_at من قيادة الاستعلام: كان يقرأ كل المشاهدات المنشورة في كل سحب، لا الجديد
            " AND user_id <> ? AND +social_at IS NULL" +
            " AND COALESCE((SELECT visible FROM view_privacy WHERE view_privacy.user_id = public_work_views.user_id), 1) = 1" +
            " AND COALESCE((SELECT private_all FROM privacy_state WHERE privacy_state.user_id = public_work_views.user_id), 0) = 0" +
            " AND COALESCE((SELECT show_recent_views FROM privacy_state WHERE privacy_state.user_id = public_work_views.user_id), 1) = 1",
          values: [userId],
        };

      // المجموعات (المفضلة، لاحقًا، أفضل 5 وغيرها): صاحب الحساب دائمًا، وللأصدقاء حسب السياسة المركزية فقط.
      case 'collections':
        return {
          sql:
            " AND (user_id = ? OR (" +
            "COALESCE((SELECT private_all FROM privacy_state WHERE privacy_state.user_id = collections.user_id), 0) = 0" +
            " AND (CASE kind" +
            " WHEN 'favorite' THEN COALESCE((SELECT share_favorites FROM privacy_state WHERE privacy_state.user_id = collections.user_id), 1) = 1 AND COALESCE((SELECT share_collections FROM privacy_state WHERE privacy_state.user_id = collections.user_id), 1) = 1" +
            " WHEN 'read_later' THEN COALESCE((SELECT share_read_later FROM privacy_state WHERE privacy_state.user_id = collections.user_id), 1) = 1 AND COALESCE((SELECT share_collections FROM privacy_state WHERE privacy_state.user_id = collections.user_id), 1) = 1" +
            " WHEN 'top' THEN COALESCE((SELECT share_top FROM privacy_state WHERE privacy_state.user_id = collections.user_id), 1) = 1" +
            " ELSE COALESCE((SELECT share_collections FROM privacy_state WHERE privacy_state.user_id = collections.user_id), 1) = 1 END)))",
          values: [userId],
        };

      // المكتبة: صاحب الحساب دائمًا، وللأصدقاء فقط إذا سمحت السياسة المركزية.
      case 'library':
        return {
          sql:
            " AND (user_id = ? OR (" +
            "COALESCE((SELECT private_all FROM privacy_state WHERE privacy_state.user_id = library.user_id), 0) = 0" +
            " AND COALESCE((SELECT share_library FROM privacy_state WHERE privacy_state.user_id = library.user_id), 1) = 1))",
          values: [userId],
        };

      // الإكمالات: صاحب الحساب دائمًا، وللأصدقاء حسب share_completions و share_activity.
      case 'completions':
        return {
          sql:
            " AND (user_id = ? OR (" +
            "COALESCE((SELECT private_all FROM privacy_state WHERE privacy_state.user_id = completions.user_id), 0) = 0" +
            " AND COALESCE((SELECT share_completions FROM privacy_state WHERE privacy_state.user_id = completions.user_id), 1) = 1" +
            " AND COALESCE((SELECT share_activity FROM privacy_state WHERE privacy_state.user_id = completions.user_id), 1) = 1))",
          values: [userId],
        };

      // التقييمات: صاحب الحساب دائمًا، وللأصدقاء حسب share_activity.
      case 'ratings':
        return {
          sql:
            " AND (user_id = ? OR (" +
            "COALESCE((SELECT private_all FROM privacy_state WHERE privacy_state.user_id = ratings.user_id), 0) = 0" +
            " AND COALESCE((SELECT share_activity FROM privacy_state WHERE privacy_state.user_id = ratings.user_id), 1) = 1))",
          values: [userId],
        };

      // المستلم يرى حالته فقط، والمرسل يحتاج حالات كل من أرسل إليهم.
      case 'recommendation_recipients':
        return {
          sql: ' AND (user_id = ? OR EXISTS (SELECT 1 FROM recommendations r WHERE r.id = recommendation_recipients.recommendation_id AND r.from_id = ?))',
          values: [userId, userId],
        };

      // المجلس: المرسل والمستلم دائمًا، وبقية الأصدقاء إن كان الإرسال
      // للمجلس ولم يُخفَ عنهم. والفريم القديم (PRIVATE) يبقى بين اثنين.
      case 'frames':
        return {
          sql: ` AND (from_id = ? OR to_id = ? OR (audience = 'MAJLIS' AND instr(hidden_json, ?) = 0)) AND ${sinceJoined('frames.born_rev')}`,
          values: [userId, userId, hiddenToken(userId), userId],
        };

      // أرشيف المحذوفات: لا يصل إلا المالك. غيره لا يعرف أن عملًا حُذف أصلًا
      case 'removed_works':
        return { sql: " AND EXISTS (SELECT 1 FROM accounts WHERE user_id = ? AND badge = 'owner')", values: [userId] };

      case 'together_invites':
        return {
          sql: ` AND (host_id = ? OR instr(invitees_json, ?) > 0 OR (invitees_json = '["*"]' AND ${sinceJoined('together_invites.born_rev')}))`,
          values: [userId, JSON.stringify(userId), userId],
        };

      // التوصية: البثّ القديم للجميع كما كان، والموجّهة القديمة خاصة، والجديدة
      // للمجلس إلا من أُخفيت عنه.
      case 'recommendations':
        return {
          sql:
            " AND (from_id = ? OR to_id = ?" +
            ` OR ((to_id IS NULL OR audience = 'MAJLIS') AND instr(hidden_json, ?) = 0)) AND ${sinceJoined('recommendations.born_rev')}`,
          values: [userId, userId, hiddenToken(userId), userId],
        };

      // النشاط الموجّه (رد/تفاعل/توصية لشخص) للفاعل والهدف فقط، ويخضع لسياسة خصوصية الفاعل.
      case 'activity':
        return {
          sql:
            // `+` يُبقي فهرس rev قائدًا: بلا ذلك يقرأ السحب سجل النشاط كله (MULTI-INDEX OR) في كل مرة
            " AND (+actor_id = ? OR ((target_user_id IS NULL OR target_user_id = ?) AND +social_at IS NULL" +
            ` AND ${activityShared('activity')}))` +
            // نشاط الترشيح يحمل نص رسالته: من يوم الدخول كالرسائل
            ` AND (verb <> 'RECOMMENDATION' OR ${sinceJoined('activity.born_rev')})`,
          values: [userId, userId, userId],
        };

      // التفاعل يراه من يرى هدفه، لا أكثر — فحص بـPK EXISTS عبر CASE ليبدأ SQLite من فهرس rev>?
      case 'majlis_reactions':
        return {
          sql:
            // CASE لا OR: تعبير واحد يُبقي فهرس rev قائدًا للصفوف (OR يحوّله إلى MULTI-INDEX يمشي على كل تفاعلات النوع)
            ` AND (CASE target_kind` +
            ` WHEN 'msg' THEN ${majlisVisible('msg', 'majlis_reactions.target_id')}` +
            ` WHEN 'frame' THEN ${majlisVisible('frame', 'majlis_reactions.target_id')}` +
            ` WHEN 'rec' THEN ${majlisVisible('rec', 'majlis_reactions.target_id')}` +
            ` WHEN 'activity' THEN ${majlisVisible('activity', 'majlis_reactions.target_id')}` +
            ` ELSE 0 END) = 1`,
          values: [
            ...majlisViewerValues('msg', userId),
            ...majlisViewerValues('frame', userId),
            ...majlisViewerValues('rec', userId),
            ...majlisViewerValues('activity', userId),
          ],
        };

      // إيصالات المجلس لصاحبها ولمرسل الرسالة وحده: «من شاف فريمي» سؤال المرسل
      case 'majlis_receipts':
        return {
          sql:
            " AND (user_id = ?" +
            " OR (target_kind = 'frame' AND EXISTS (SELECT 1 FROM frames f WHERE f.id = majlis_receipts.target_id AND f.from_id = ?))" +
            " OR (target_kind = 'rec' AND EXISTS (SELECT 1 FROM recommendations r WHERE r.id = majlis_receipts.target_id AND r.from_id = ?)))",
          values: [userId, userId, userId],
        };

      // المشاهد يرى إيصالاته، والفاعل يرى إيصالات حدثه لعرض delivered/seen.
      // Seek on activity_receipts_rev (rev > ?) and verify actor_id via PK lookup on activity(id),
      // avoiding full historical scans of activity by actor_id on every poll.
      case 'activity_receipts':
        return {
          sql: ' AND (user_id = ? OR EXISTS (SELECT 1 FROM activity a WHERE a.id = activity_receipts.event_id AND a.actor_id = ?))',
          values: [userId, userId],
        };

      default:
        return { sql: '', values: [] };
    }
  };

  /** كل جداول الفروقات في نافذة أرقام واحدة. `upper` غائب = إلى آخر ما كُتب. */
  const readWindow = async (lower: number, upper: number | null) => {
    const results = await env.DB.batch<Record<string, unknown>>(DELTA_TABLES.map(([table, columns]) => {
      const scope = deltaScope(table);
      return env.DB.prepare(
        `SELECT ${columns} FROM ${table} WHERE rev > ?${upper === null ? '' : ' AND rev <= ?'}${scope.sql} ORDER BY rev LIMIT ${PAGE_SIZE}`,
      // سحبٌ كامل يبدأ من تحت الصفر: الحسابات الثلاثة وملفاتها زرعتها الهجرة
      // بـrev = 0، و`rev > 0` كان يُسقطها من كل جهاز — فتظهر «صديق» مكان الاسم
      // ويخلو المجلس من الوجوه حتى يعدّل صاحب الحساب ملفه
      ).bind(lower, ...(upper === null ? [] : [upper]), ...scope.values);
    }));

    const tables = new Map<string, Array<Record<string, unknown>>>();
    const pages: DeltaPage[] = [];
    let count = 0;
    for (const [index, result] of results.entries()) {
      const entry = DELTA_TABLES[index];
      if (!entry) continue;
      const [table, columns] = entry;
      let rows = result.results ?? [];
      const truncated = rows.length >= PAGE_SIZE;

      // الـcursor عددي فقط، لذلك لا يجوز أن يقطع صفحة في منتصف مجموعة
      // تشترك في rev واحد. مثال قاتل: 499 صفًا على rev=10 ثم أول صف من مئة
      // على rev=11. لو رفعنا المؤشر إلى 11 تضيع التسعة والتسعون الباقية لأن
      // الجولة التالية تطلب `rev > 11`.
      //
      // عند بلوغ السقف نستنزف **مجموعة الـrev الأخيرة كاملة** ونستبدل بها
      // الجزء الذي وصل منها في الصفحة. هذا يعالج سواء كانت الصفحة كلها على
      // rev واحد أو بدأت بمراجعات أقدم ثم قُطعت داخل المراجعة الأخيرة.
      if (truncated) {
        const lastRev = Number(rows[rows.length - 1]?.['rev'] ?? 0);
        const boundaryStart = rows.findIndex((row) => Number(row['rev'] ?? 0) === lastRev);
        const scope = deltaScope(table);
        const boundary = await env.DB.prepare(
          `SELECT ${columns} FROM ${table} WHERE rev = ?${scope.sql} ORDER BY rev`,
        ).bind(lastRev, ...scope.values).all<Record<string, unknown>>();
        rows = [...rows.slice(0, boundaryStart), ...(boundary.results ?? rows.slice(boundaryStart))];
        // قد توجد مراجعات أعلى من lastRev؛ نبقي more=true فتُسحب في الجولة
        // التالية. وإن لم توجد، ستكون الجولة التالية فارغة وتلحق serverRev.
      }
      count += rows.length;
      tables.set(table, rows);
      pages.push({ truncated, maxRev: rows.reduce((max, row) => Math.max(max, Number(row['rev'] ?? 0)), cursor) });
    }
    return { tables, pages, count };
  };

  const changes: Record<string, unknown[]> = {};
  for (const [table] of DELTA_TABLES) changes[table] = [];
  const deliver = (tables: Map<string, Array<Record<string, unknown>>>, upTo: number): number => {
    let sent = 0;
    for (const [table, rows] of tables) {
      for (const row of rows) {
        // كيانات فحص الخادم (`verify.mjs` يكتب `__verify__…` في جداول مشتركة كـworks)
        // لا تصل أي جهاز. المؤشر يُحسب من الصفوف كلها فلا يتعطل السحب.
        if (Number(row['rev'] ?? 0) > upTo || isInternalRef(row['series_ref']) || isInternalRef(row['chapter_key'])) continue;
        changes[table]!.push(row);
        sent += 1;
      }
    }
    return sent;
  };
  const page = (at: number, more: boolean) =>
    json({ protocol: SYNC_PROTOCOL, features: SYNC_FEATURES, reset: false, cursor: at, serverRev, more, changes });

  /*
   * جهاز بعيد عن آخر رقم (جديد، أو غاب طويلًا، أو يراجع مرآته كاملة كل أسبوع) يُسحب بنوافذ أرقام.
   * السقف لكل جدول والمؤشر واحد، والمؤشر يتوقف عند أول جدول مقطوع: بلا نافذة يقرأ كل طلب 500 صف من كل
   * جدول ثم يرمي أغلبها ويعيدها في التالي (جهاز واحد: 191 طلبًا و1.5 مليون صف). النافذة تقرأ كل صف مرة،
   * وتتسع حيث الأرقام فارغة وتضيق حيث تزدحم.
   */
  let lower = lowerRev;
  let span = CATCH_UP_SPAN;
  let delivered = 0;
  for (let round = 0; round < CATCH_UP_ROUNDS && serverRev - lower > span; round += 1) {
    const upper = lower + span;
    const { tables, pages, count } = await readWindow(lower, upper);
    // المؤشر بعد قطعٍ هو أصغر ما بلغه جدولٌ مقطوع، لا أعلى rev في الدفعة: `nextDeltaCursor` تحمل القاعدة واختبارها.
    const reached = nextDeltaCursor(pages, { cursor: lower, serverRev: upper });
    delivered += deliver(tables, reached.cursor);
    // قُطع جدول: ما بعد القطع يُعاد، فالنافذة التالية بقدر ما اتسع له
    span = reached.more
      ? Math.max(1, reached.cursor - lower)
      : Math.floor(span * Math.min(8, Math.max(1, CATCH_UP_ROWS / 4 / Math.max(1, count))));
    lower = reached.cursor;
    if (delivered >= CATCH_UP_ROWS) break;
  }
  // توقف النوافذ عند سقف الجولات أو ما يكفي من الصفوف: الباقي في الطلب التالي
  if (delivered >= CATCH_UP_ROWS || serverRev - lower > span) return page(lower, lower < serverRev);

  const { tables, pages } = await readWindow(lower, null);
  const next = nextDeltaCursor(pages, { cursor: Math.max(cursor, lower), serverRev });
  deliver(tables, next.more ? next.cursor : Infinity);
  return page(next.cursor, next.more);
}

/** ما يُنشئه عضو واحد في الخط المشترك يوميًا. فوقه تُرفض تقاريره حتى الغد (members.quota). */
export const OBSERVE_DAILY_EVENTS = 500;

async function observeWithQuota(request: Request, env: Env, userId: string, now: number): Promise<Response> {
  const day = Math.floor(now / 86_400_000);
  const row = await env.DB.prepare("SELECT used FROM member_quota WHERE user_id = ? AND day = ? AND kind = 'observe'")
    .bind(userId, day)
    .first<{ used: number }>();
  if (Number(row?.used ?? 0) >= OBSERVE_DAILY_EVENTS) return json({ error: 'quota', limit: OBSERVE_DAILY_EVENTS }, { status: 429 });
  return handleUpdatesObserve(request, env as UpdatesEnv, now, async (units) => {
    await env.DB.batch([
      env.DB.prepare(
        `INSERT INTO member_quota (user_id, day, kind, used) VALUES (?, ?, 'observe', ?)
         ON CONFLICT (user_id, day, kind) DO UPDATE SET used = member_quota.used + excluded.used`,
      ).bind(userId, day, units.length),
      env.DB.prepare('DELETE FROM member_quota WHERE user_id = ? AND day < ?').bind(userId, day - 1),
    ]);
  });
}

/** لقطة عامة بلا بيانات مستخدمين. لا نضعها في جدول المزامنة الشخصي. */
async function handleSourceLatest(request: Request, env: Env, path: string, now: number): Promise<Response> {
  if (request.method === 'GET' && path === '/v1/source-latest') {
    const { results } = await env.DB.prepare('SELECT source_id, payload, fetched_at FROM source_latest WHERE payload IS NOT NULL').all<{ source_id: string; payload: string; fetched_at: number }>();
    return json({ sources: results.map((row) => ({ sourceId: row.source_id, value: JSON.parse(row.payload), fetchedAt: row.fetched_at })) });
  }
  if (request.method !== 'POST') return json({ error: 'method' }, { status: 405 });
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const sourceId = typeof body?.['sourceId'] === 'string' ? body['sourceId'].trim() : '';
  // هذا مفتاح اللقطة، لذلك يبقى المعرّف كاملًا كما أعطاه المحرك (حزمة، حزمة@لغة، حزمة#رقم).
  if (sourceId.length > 120 || !/^[\w.:-]+(?:@[a-z0-9-]+|#-?\d+)?$/i.test(sourceId)) return json({ error: 'source' }, { status: 400 });
  if (path === '/v1/source-latest/claim') {
    const leaseToken = crypto.randomUUID();
    // 45 ثانية لتحميل المحرك و20 ثانية لرد الموقع، مع مهلة قصيرة لإرسال اللقطة.
    const leaseUntil = now + 75_000;
    const out = await env.DB.prepare(
      `INSERT INTO source_latest (source_id, lease_until, lease_token) VALUES (?, ?, ?)
       ON CONFLICT (source_id) DO UPDATE SET lease_until = excluded.lease_until, lease_token = excluded.lease_token
       WHERE source_latest.fetched_at < ? AND source_latest.lease_until < ?`,
    ).bind(sourceId, leaseUntil, leaseToken, now - 60_000, now).run();
    const claimed = Number(out.meta?.changes ?? 0) > 0;
    return json({ claimed, leaseUntil, ...(claimed ? { leaseToken } : {}) });
  }
  if (path !== '/v1/source-latest') return json({ error: 'not_found' }, { status: 404 });
  const value = body?.['value'] as { mangas?: unknown[]; hasNextPage?: unknown } | null;
  if (!value || !Array.isArray(value.mangas) || value.mangas.length > 100) return json({ error: 'listing' }, { status: 400 });
  const payload = JSON.stringify({ mangas: value.mangas, hasNextPage: Boolean(value.hasNextPage) });
  if (payload.length > 160_000) return json({ error: 'listing_too_large' }, { status: 413 });
  const leaseUntil = asNumber(body?.['leaseUntil']);
  const leaseToken = asString(body?.['leaseToken'], 64);
  if (!leaseToken) return json({ ok: false, fetchedAt: now });
  const published = await env.DB.prepare(
    'UPDATE source_latest SET payload = ?, fetched_at = ?, lease_until = 0, lease_token = NULL WHERE source_id = ? AND lease_until = ? AND lease_token = ? AND lease_until > ?',
  ).bind(payload, now, sourceId, leaseUntil, leaseToken, now).run();
  return json({ ok: Number(published.meta?.changes ?? 0) > 0, fetchedAt: now });
}

// ───────────────────────────── الكتابة ─────────────────────────────

interface IncomingOp {
  opId: string;
  kind: string;
  payload: Record<string, unknown>;
}

async function appliedOpIds(ops: readonly IncomingOp[], env: Env): Promise<Set<string>> {
  const out = new Set<string>();
  const ids = [...new Set(ops.map((op) => op.opId))];
  const CHUNK = 90;
  for (let offset = 0; offset < ids.length; offset += CHUNK) {
    const chunk = ids.slice(offset, offset + CHUNK);
    if (chunk.length === 0) continue;
    const placeholders = chunk.map(() => '?').join(', ');
    const { results } = await env.DB.prepare(
      `SELECT op_id FROM applied_ops WHERE op_id IN (${placeholders})`,
    )
      .bind(...chunk)
      .all<{ op_id: string }>();
    for (const row of results) out.add(row.op_id);
  }
  return out;
}

/** مرجع داخلي (فحص/اختبار) لا يُعرض لمستخدم أبدًا. */
export const isInternalRef = (value: unknown): boolean => typeof value === 'string' && value.startsWith('__');


/**
 * غلاف يُحفظ للجميع: رابط http(s) لمضيف عام (أو مسار نسبي) بلا محارف تكسر `url()` في CSS. غيره (مخطط آخر، مسار محلي على
 * جهاز، نص يحقن رابطًا ثانيًا) يُهمل ولا يُرفض الطلب: الغلاف المشترك «أول غلاف يفوز»، فلا يدخله ما لا يصلح للكل.
 */
function coverOf(value: unknown, max = 600): string | null {
  const v = asString(value, max);
  if (!v || /[\s"'()\\<>]/.test(v)) return null;
  // بلا مخطط: مسار نسبي لا يحمّل شيئًا من خارج التطبيق، يبقى كما كان. أي مخطط غير http(s) (javascript: وdata: وfile:) يُهمل.
  if (!/^[a-z][a-z0-9+.-]*:/i.test(v)) return v;
  if (!/^https?:\/\//i.test(v)) return null;
  try {
    const host = new URL(v).hostname.toLowerCase();
    if (host === 'localhost' || host.endsWith('.localhost') || /^127\./.test(host) || host === '[::1]' || host === '0.0.0.0') return null;
  } catch {
    return null;
  }
  return v;
}

function asString(value: unknown, max = 500): string | null {
  if (typeof value !== 'string') return null;
  // القصّ قد يشطر رمزًا تعبيريًا، ونصفه وحده يُسقط الدفعة كلها عند بناء الرابط: يُحذف النصف
  return value.trim().slice(0, max).replace(/\p{Surrogate}/gu, '') || null;
}

/**
 * العمل كما يحتاجه محرّك المستلم ليطلب الفصل نفسه، لا أكثر.
 *
 * `memo` يعود كما خرج من المصدر (عقد lib 1.6). الوصف والتصنيفات تسقط: لا
 * يحتاجها القارئ الصغير، وتكبّر كل صف بلا فائدة.
 */
function frameWork(value: unknown) {
  if (!value || typeof value !== 'object') return null;
  const v = value as Record<string, unknown>;
  const url = asString(v['url'], 1000);
  if (!url) return null;
  return {
    url,
    title: asString(v['title'], 300) ?? '',
    thumbnailUrl: asString(v['thumbnailUrl'], 600),
    memo: typeof v['memo'] === 'string' ? v['memo'].slice(0, 4000) : '',
  };
}

function frameChapter(value: unknown) {
  if (!value || typeof value !== 'object') return null;
  const v = value as Record<string, unknown>;
  const url = asString(v['url'], 1000);
  if (!url) return null;
  const chapterNumber = typeof v['chapterNumber'] === 'number' && Number.isFinite(v['chapterNumber'])
    ? v['chapterNumber']
    : -1;
  return {
    url,
    name: asString(v['name'], 300) ?? '',
    chapterNumber,
    scanlator: asString(v['scanlator'], 200),
    memo: typeof v['memo'] === 'string' ? v['memo'].slice(0, 4000) : '',
  };
}

/**
 * نسخ العمل كما يرسلها العميل، مقصوصةً إلى ما يلزم لفتحها: المصدر ورابط
 * العمل عنده وعنوانه وغلافه و`memo`. لا فصول ولا نبذة — تلك تُجلب من المصدر.
 */
export const MAX_WORK_EDITIONS = 24;
/** فصول دفعة «قرأته كله» الواحدة. أكبر مانهوا عندنا دون ألفين. */
export const MAX_MARK_KEYS = 5000;
export function workEditions(value: unknown) {
  if (!Array.isArray(value)) return null;
  const out: Array<{ sourceId: string; label: string; manga: ReturnType<typeof frameWork> }> = [];
  const seen = new Set<string>();
  for (const item of value.slice(0, MAX_WORK_EDITIONS)) {
    if (!item || typeof item !== 'object') continue;
    const v = item as Record<string, unknown>;
    const sourceId = asString(v['sourceId'], 120);
    const manga = frameWork(v['manga']);
    if (!sourceId || !manga || seen.has(sourceId)) continue;
    seen.add(sourceId);
    out.push({ sourceId, label: asString(v['label'], 60) ?? sourceId, manga });
  }
  return out.length ? out : null;
}

/**
 * وقت الحدث الأصلي من العميل (استعادة نسخة: تاريخ إضافة العمل، آخر قراءة)، بشرط ألا يتجاوز الآن. بلاه يصير كل ما
 * استُعيد «أُضيف اليوم» و«قُرئ الآن». لا يُقبل وقت في المستقبل ولا قيمة غير موجبة.
 */
function pastOrNow(value: unknown, now: number): number {
  const at = asNumber(value);
  return at !== null && at > 0 && at <= now ? Math.floor(at) : now;
}

/** خبر للأصدقاء ما حدث خلال يوم. الأقدم استعادة نسخة: ألف عمل قديم ليست ألف نشاط جديد عندهم. */
const isNews = (at: unknown, now: number): boolean => pastOrNow(at, now) >= now - 86_400_000;

function asNumber(value: unknown): number | null {
  const n = typeof value === 'string' ? Number(value) : value;
  return typeof n === 'number' && Number.isFinite(n) ? n : null;
}

function isIsoDay(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const at = Date.parse(`${value}T00:00:00Z`);
  return Number.isFinite(at) && new Date(at).toISOString().slice(0, 10) === value;
}

/** يوم الاستخدام. جهاز ساعته متقدمة قرأ فعلًا: وقته يُحسب ليوم الخادم، ولا يُرمى ولا يُكتب في يوم لم يأتِ. */
function usageDay(supplied: unknown, now: number): string | null {
  const today = new Date(now).toISOString().slice(0, 10);
  if (supplied == null) return today;
  const day = asString(supplied, 10);
  if (!day || !isIsoDay(day)) return null;
  return day > today ? today : day;
}

/**
 * يترجم عملية واحدة إلى جُمل D1.
 *
 * `null` تعني عملية غير صالحة: تُسجّل كمطبَّقة ولا تُنفّذ. الرفض بخطأ يجعل
 * طابور العميل يتوقف عند عملية فاسدة إلى الأبد، وهذا يجمّد المزامنة كلها.
 */
/**
 * ما يحتاجه تحويل العملية من حالة خارجية.
 *
 * `accounts` يلزم لتوصية «للجميع»: المستلمون ليسوا في الحمولة. يُقرأ مرة واحدة
 * لكل طلب وفقط عند وجود عملية تحتاجه، لا مرة لكل عملية.
 */
export interface OpContext {
  accounts: readonly string[];
  /** «أبلغ عن مشكلة»: من يستلم، وما يسمح به حد اليوم من عمليات هذا الطلب. */
  reports?: { owners: readonly string[]; allowed: ReadonlySet<string> };
  /** metadata only for comments referenced by reply/reaction ops in this request */
  comments?: Readonly<Record<string, { authorId: string; seriesRef: string }>>;
  /** حساب المالك من جهاز لم يثبت كلمة مروره: عمليات المالك بلا أثر (owner-proof.ts). */
  ownerLimited?: boolean;
}

/** شرط المالك بعلامة `?` واحدة (معرّف الحساب)، أو شرط لا يتحقق أبدًا بنفس العلامة. */
const ownerSql = (ctx: OpContext) => (ctx.ownerLimited ? '(? IS NULL)' : "EXISTS (SELECT 1 FROM accounts WHERE user_id = ? AND badge = 'owner')");

/**
 * ينتج إشعارًا لكل مستلم.
 *
 * هذا هو المُنتِج العام: أي نظام يريد إشعارًا (توصيات، ردود، تفاعلات) يستدعيه
 * ولا يكتب في جدول الإشعارات بنفسه. مفتاح الصف مشتق من `op_id` والمستلم، فإعادة
 * تسليم العملية لا تُنتج إشعارًا ثانيًا لنفس الحدث.
 */
function notificationStatements(
  db: Env['DB'],
  input: {
    opId: string;
    kind: string;
    recipients: readonly string[];
    actorId: string;
    seriesRef?: string | null;
    body?: string | null;
    link?: string | null;
    /** ما يُبنى منه نص الإشعار (lib/notifications.js): الترشيح يحمل اسم العمل ومكانه. */
    meta?: Record<string, unknown> | null;
    now: number;
    rev: number;
  },
): D1PreparedStatement[] {
  return input.recipients.map((recipient) =>
    db
      .prepare(
        `INSERT INTO notifications
           (id, user_id, kind, actor_id, series_ref, body, link, meta, read, seen, created_at, rev)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, 0, ?, ?)
         ON CONFLICT (id) DO NOTHING`,
      )
      .bind(
        notificationId(input.opId, recipient),
        recipient,
        input.kind,
        input.actorId,
        input.seriesRef ?? null,
        input.body ?? null,
        input.link ?? null,
        input.meta ? JSON.stringify(input.meta) : null,
        input.now,
        input.rev,
      ),
  );
}

/**
 * فصل/حلقة جديدة فعلًا لعمل في مفضلة أحد: إشعار واحد لكل (شخص، عمل) يتجمّع.
 *
 * - المصدر محرك التحديثات (حدث جديد لا خط أساس)، فيصل حتى لو جهاز صاحبه لم يفحص.
 * - التجميع: ما دام الإشعار غير مقروء يتسع مداه (الفصل 118 ← «118–120») ويعود غير معروض؛
 *   بعد قراءته يبدأ إشعار جديد بالوحدة الجديدة وحدها.
 * - العمل المحذوف من التطبيق لا يُشعر به أحد.
 * - النص يُركَّب عند العرض من الجسم (JSON صغير): t العنوان، k النوع، s الموسم، a..b المدى، c الغلاف.
 */
/**
 * رسالة في المجلس: إشعار لكل عضو غير المرسل، واحد لكل (مرسل، مستلم) يتجمّع.
 * غير المقروء يعدّ (n) ويحمل آخر رسالة (p)؛ المقروء يبدأ من جديد. الصوتية بلا نص (v).
 * الرابط يحمل معرّف آخر رسالة، فحذفها للجميع يمسح معاينتها من الإشعار أيضًا.
 */
function messageNotificationStatements(
  db: Env['DB'],
  input: { messageId: string; senderId: string; accounts: readonly string[]; preview: string | null; voice: boolean; now: number; rev: number },
): D1PreparedStatement[] {
  // body نص الرسالة كما هو (مقروء في النسخ القديمة)، والعدّ في meta
  const body = input.voice ? 'رسالة صوتية 🎤' : (input.preview ?? '').slice(0, 140);
  const meta = JSON.stringify(input.voice ? { v: 1, n: 1 } : { n: 1 });
  return notificationTargets({ accounts: input.accounts, actorId: input.senderId }).map((recipient) =>
    db
      .prepare(
        `INSERT INTO notifications (id, user_id, kind, actor_id, series_ref, body, meta, link, read, seen, created_at, rev)
         SELECT ?, ?, 'MESSAGE', ?, NULL, ?, ?, ?, 0, 0, ?, ?
          WHERE EXISTS (SELECT 1 FROM majlis_messages WHERE id = ? AND rev = ?)
         ON CONFLICT (id) DO UPDATE SET
           body = excluded.body,
           meta = json_set(excluded.meta, '$.n',
                    CASE WHEN notifications.read = 0 AND json_valid(notifications.meta)
                         THEN COALESCE(json_extract(notifications.meta, '$.n'), 1) + 1 ELSE 1 END),
           link = excluded.link, read = 0, seen = 0, created_at = excluded.created_at, rev = excluded.rev`,
      )
      .bind(`msg:${input.senderId}:${recipient}`.slice(0, NOTIFICATION_ID_MAX), recipient, input.senderId, body, meta,
        `vantara://majlis/msg/${input.messageId}`, input.now, input.rev, input.messageId, input.rev),
  );
}

function socialActivityStatements(
  db: Env['DB'],
  input: {
    opId: string;
    actorId: string;
    verb: string;
    seriesRef?: string | null;
    targetUserId?: string | null;
    link?: string | null;
    payload?: Record<string, unknown>;
    now: number;
    rev: number;
    /** معرّف ثابت للحدث (إنهاء فصل: واحد لكل مستخدم+فصل مهما تكرر). */
    eventId?: string;
    /**
     * نشاط إنهاء: يحترم خصوصية الفاعل في SQL نفسه — لا يُنشأ إن أخفى
     * الإنهاء، ويُعلَّق ساعة إن أخفى عمله الحالي.
     */
    completion?: boolean;
  },
): D1PreparedStatement[] {
  const eventId = input.eventId ?? `${input.opId}:activity`;
  const gate = input.completion ? ` WHERE ${SQL_SHARES_COMPLETIONS}` : '';
  const socialAt = input.completion ? `CASE WHEN ${sqlHidesCurrent(input.now)} THEN ? ELSE NULL END` : 'NULL';
  // بلا صف إيصال لكل عضو: كان أكثر من نصف كتابة كل نشاط (صف وأربعة فهارس لكل عضو)، ولا عميل يملؤه ولا شاشة تعرضه
  return [
    db
      .prepare(
        `INSERT INTO activity
           (id, actor_id, verb, series_ref, target_user_id, link, payload, created_at, rev, born_rev, social_at)
         SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ${socialAt}${gate}
         ON CONFLICT (id) DO NOTHING`,
      )
      .bind(
        eventId,
        input.actorId,
        input.verb,
        input.seriesRef ?? null,
        input.targetUserId ?? null,
        input.link ?? null,
        JSON.stringify(input.payload ?? {}),
        input.now,
        input.rev,
        input.rev,
        ...(input.completion ? [input.actorId, input.now + SOCIAL_GRACE_MS, input.actorId] : []),
      ),
  ];
}

/**
 * يسجّل وصف العمل إن حملته العملية.
 *
 * كل عملية تشير إلى عمل تمرّ من هنا: العضوية والتوصية والإضافة للمكتبة. الوصف
 * الفارغ لا يكتب شيئًا، والقيمة الفارغة لا تمحو قيمة قائمة — `COALESCE` يمنع
 * مصدرًا يرجع بلا غلاف من محو غلاف وصلنا من مصدر آخر (نفس قاعدة `mergeWork`).
 */
function workStatements(
  db: Env['DB'],
  input: {
    seriesRef: string;
    title?: string | null;
    coverUrl?: string | null;
    sourceId?: string | null;
    now: number;
    rev: number;
    /**
     * لا يُكتب وصف العمل إن كان هذا المستخدم أخفى عمله الحالي: جدول الأعمال
     * يراه الجميع، وعملٌ جديد يظهر فيه لحظة قراءته يكشفه. يُكتب عند النشر.
     */
    unlessHiddenBy?: string;
  },
): D1PreparedStatement[] {
  // مرجعٌ داخلي ليس عنوانًا: جهازٌ لم يعرف اسم العمل لا يكتبه على الجميع
  const title = input.title && !/^ext:/i.test(input.title) ? input.title : null;
  input = { ...input, title };
  if (!input.title && !input.coverUrl && !input.sourceId) return [];
  return [
    db
      .prepare(
        `INSERT INTO works (series_ref, title, cover_url, source_id, updated_at, rev)
         SELECT ?, ?, ?, ?, ?, ?
          WHERE ${input.unlessHiddenBy ? `NOT (${sqlHidesCurrent(input.now)})` : '1'}
         ON CONFLICT (series_ref) DO UPDATE SET
           title = COALESCE(excluded.title, works.title),
           -- غلاف العمل الموحّد ثابت: أول غلاف يُعرف يبقى، ولا يستبدله مصدر آخر
           -- ولا نسخة أخرى (كانت كل عملية تكتب غلاف نسختها فيتبدّل الغلاف بين الشاشات)
           cover_url = COALESCE(works.cover_url, excluded.cover_url),
           source_id = CASE WHEN works.cover_url IS NULL THEN COALESCE(excluded.source_id, works.source_id) ELSE COALESCE(works.source_id, excluded.source_id) END,
           updated_at = MAX(works.updated_at, excluded.updated_at),
           rev = excluded.rev`,
      )
      .bind(
        input.seriesRef,
        input.title ?? null,
        input.coverUrl ?? null,
        input.sourceId ?? null,
        input.now,
        input.rev,
        ...(input.unlessHiddenBy ? [input.unlessHiddenBy] : []),
      ),
  ];
}

export function statementsFor(
  op: IncomingOp,
  userId: string,
  rev: number,
  now: number,
  env: Env,
  ctx: OpContext = { accounts: [] },
): D1PreparedStatement[] | null {
  const db = env.DB;
  const p = op.payload;

  switch (op.kind) {
    // «أبلغ عن مشكلة»: نص حر يصل مالك الخادم وحده إشعارًا (SYSTEM: النسخ القديمة تعرضه). النص غير موثوق، ويُعرض نصًا لا HTML
    case 'report.send': {
      const clean = (value: unknown, max: number) => asString(typeof value === 'string' ? value.replace(/[\u0000-\u0009\u000B-\u001F\u007F\u200E\u200F\u202A-\u202E\u2066-\u2069]/g, ' ') : null, max);
      const text = clean(p['text'], 2000);
      if (!text || !ctx.reports?.allowed.has(op.opId) || !ctx.reports.owners.length) return null;
      const platform = asString(p['platform'], 10) ?? '';
      const version = asString(p['version'], 24) ?? '';
      const meta = JSON.stringify({
        r: 1,
        s: clean(p['screen'], 160),
        p: ['android', 'windows', 'web'].includes(platform) ? platform : null,
        v: /^[\w.+-]+$/.test(version) ? version : null,
      });
      return ctx.reports.owners.map((owner) => db
        .prepare(
          `INSERT INTO notifications (id, user_id, kind, actor_id, body, meta, read, seen, created_at, rev)
           VALUES (?, ?, 'SYSTEM', ?, ?, ?, 0, 0, ?, ?) ON CONFLICT (id) DO NOTHING`,
        )
        .bind(`${reportPrefix(userId, now)}:${op.opId}:${owner}`.slice(0, NOTIFICATION_ID_MAX), owner, userId, text, meta, now, rev));
    }
    case 'progress.set': {
      const chapterKey = asString(p['chapterKey'], 200);
      const seriesRef = asString(p['seriesRef'], 200);
      if (!chapterKey || !seriesRef) return null;
      // التحقق والحدّ من دالة المجال؛ الدمج نفسه بـMAX في SQL أدناه.
      // القاعدة واحدة في المكانين: التقدم لا يرجع. أي تعديل هنا يلزمه تعديل
      // `mergeProgress` ومعه اختباره.
      const normalized = mergeProgress(null, {
        page: asNumber(p['page']) ?? 0,
        ratio: asNumber(p['ratio']) ?? 0,
      });
      return [
        db
          .prepare(
            // كتابة لا تتقدم لا تلمس الصف (`WHERE` في آخره، #323 U-21/U-07): كانت تحدّث updated_at
            // وrev، فتصير نظرة ثوانٍ على فصل قديم مكتمل «آخر قراءة» ويقلب «تابع» إليه، وتسحب الأجهزة
            // الأخرى تغييرًا فارغًا كل 5 ثوانٍ.
            // `owner_synced = 0`: هذه الكتابة صادرة حتى يُقرّها مالك التقدم.
            // القيمة المدموجة قد تتغير بـMAX هنا، فالإقرار القديم لا يصلح لها —
            // وإلا اعتُبر تقدم لم يره المالك مؤكَّدًا فسقط بلا دفع.
            `INSERT INTO progress
               (user_id, chapter_key, series_ref, page, ratio, updated_at, rev, owner_synced)
             VALUES (?, ?, ?, ?, ?, ?, ?, 0)
             ON CONFLICT (user_id, chapter_key) DO UPDATE SET
               page = MAX(progress.page, excluded.page),
               ratio = MAX(progress.ratio, excluded.ratio),
               updated_at = MAX(progress.updated_at, excluded.updated_at),
               rev = excluded.rev,
               owner_synced = CASE
                 WHEN MAX(progress.page, excluded.page) = progress.page
                  AND MAX(progress.ratio, excluded.ratio) = progress.ratio
                 THEN progress.owner_synced ELSE 0 END
             WHERE excluded.page > progress.page OR excluded.ratio > progress.ratio`,
          )
          .bind(userId, chapterKey, seriesRef, normalized.page, normalized.ratio, pastOrNow(p['at'], now), rev),
      ];
    }

    /**
     * إقرار المالك.
     *
     * يُرسل بعد نجاح الكتابة عند مالك التقدم. الشرط `page <= ?` يمنع إقرارًا
     * متأخرًا من تثبيت قيمة تجاوزها الجهاز بعد إرسال الإقرار: إقرار الصفحة 12
     * لا يجوز أن يُسكت صفًّا صار 30.
     *
     * الصفحة وحدها في الشرط: المالك يحفظ الصفحة و`completed` ولا يعرف نسبة
     * داخل الصفحة، فمطالبته بإقرار نسبة لا يملكها تعني صندوقًا لا يُصرَّف أبدًا.
     */
    /**
     * موضع التوقف داخل حلقة أو فيلم (ANX1). «الأحدث يفوز» بوقت القياس `at` لا «الأكبر»: من أعاد الحلقة من بدايتها
     * على جهاز يجد البداية على أجهزته الأخرى، ولا يرجع إليه موضع قديم. `at` من الجهاز مقيّد بوقت الخادم (لا مستقبل)،
     * وعملية متأخرة (طابور بلا شبكة) أقدم مما حُفظ لا تغلبه. مفاتيح الفيديو وحدها: لا تمس تقدم المانجا.
     */
    case 'position.set': {
      const mediaKey = asString(p['mediaKey'], 200);
      const seriesRef = asString(p['seriesRef'], 160);
      const position = asNumber(p['positionMs']);
      const duration = asNumber(p['durationMs']);
      const at = Math.min(asNumber(p['at']) ?? now, now);
      if (!mediaKey || !seriesRef || !/^(anime|cinema):[^#\s]{1,120}#(ep:\d{1,5}(\.\d{1,2})?|s:\d{1,3}#e:\d{1,5})$/.test(mediaKey)) return null;
      if (mediaKey.slice(0, mediaKey.indexOf('#')) !== seriesRef) return null;
      const DAY = 24 * 3_600_000;
      if (position === null || duration === null || position < 0 || duration <= 0 || duration > DAY || position > duration + 60_000) return null;
      if (!Number.isFinite(at) || at <= 0) return null;
      return [
        db
          .prepare(
            `INSERT INTO playback_positions (user_id, media_key, series_ref, position_ms, duration_ms, watched_at, rev)
             VALUES (?, ?, ?, ?, ?, ?, ?)
             ON CONFLICT (user_id, media_key) DO UPDATE SET
               position_ms = excluded.position_ms,
               duration_ms = excluded.duration_ms,
               watched_at = excluded.watched_at,
               rev = excluded.rev
             WHERE excluded.watched_at > playback_positions.watched_at`,
          )
          .bind(userId, mediaKey, seriesRef, Math.round(position), Math.round(duration), Math.round(at), rev),
      ];
    }

    case 'progress.confirm': {
      const chapterKey = asString(p['chapterKey'], 200);
      const page = asNumber(p['page']);
      if (!chapterKey || page === null) return null;
      return [
        db
          .prepare(
            `UPDATE progress SET owner_synced = 1, rev = ?
              WHERE user_id = ? AND chapter_key = ? AND page <= ?`,
          )
          .bind(rev, userId, chapterKey, Math.max(0, Math.floor(page))),
      ];
    }

    // العمليتان التاليتان تراكميتان (+1 و+ms)، فهما وحدهما غير معرّفتين
    // بطبيعتهما. الحرس `NOT EXISTS` يجعل إعادة التسليم بلا أثر داخل نفس
    // الدفعة الذرّية التي تحجز op_id — انظر handleOps.
    case 'chapter.complete': {
      const chapterKey = asString(p['chapterKey'], 200);
      const seriesRef = asString(p['seriesRef'], 200);
      if (!chapterKey || !seriesRef) return null;
      // يُفرض على الخادم: عميل قديم أو معطوب يستطيع أن يرسل هذه لكل فتح،
      // والإحصائيات هي ما يراه الأصدقاء.
      if (!isCompletedRead({ ratio: asNumber(p['ratio']) ?? 0, activeMs: asNumber(p['activeMs']) ?? 0 })) {
        return null;
      }
      return [
        // القراءة وحدها تكفي ليعرف الأصدقاء العمل باسمه وغلافه: عملٌ لم يُضف
        // للمكتبة كان يظهر في سجلّك عندهم بمرجعه الخام
        ...workStatements(db, {
          seriesRef,
          title: asString(p['seriesTitle'], 300),
          coverUrl: coverOf(p['coverUrl']),
          now,
          rev,
          unlessHiddenBy: userId,
        }),
        db
          .prepare(
            `INSERT INTO chapter_reads
               (user_id, chapter_key, series_ref, chapter_number, read_count, first_read_at, last_read_at, rev)
             SELECT ?, ?, ?, ?, 1, ?, ?, ?
              WHERE NOT EXISTS (SELECT 1 FROM applied_ops WHERE op_id = ?)
             ON CONFLICT (user_id, chapter_key) DO UPDATE SET
               read_count = chapter_reads.read_count + 1,
               last_read_at = excluded.last_read_at,
               rev = excluded.rev`,
          )
          .bind(userId, chapterKey, seriesRef, asNumber(p['chapterNumber']), now, now, rev, op.opId),
        ...socialActivityStatements(db, {
          opId: op.opId,
          actorId: userId,
          verb: 'CHAPTER_DONE',
          seriesRef,
          link: socialLinkFor({ kind: 'work', seriesRef }),
          payload: { chapter: asNumber(p['chapterNumber']) },
          now,
          rev,
          // حدث واحد لكل مستخدم + فصل: الإعادة وجهاز ثانٍ وإعادة المحاولة لا تكرّره
          eventId: `done:${userId}:${chapterKey}`.slice(0, 250),
          completion: true,
        }),
      ];
    }

    /**
     * أنهى حلقة أنمي (المشغّل عند 90%). مثل إنهاء الفصل: حدث واحد لكل مستخدم +
     * حلقة، ويحترم خصوصية صاحبه (إخفاء الإنهاء، ومهلة من أخفى عمله الحالي).
     * لا يمسّ chapter_reads: الحلقات لا تُعدّ فصولًا.
     */
    case 'episode.complete': {
      const seriesRef = asString(p['seriesRef'], 200);
      const episode = asNumber(p['episode']);
      // أنمي `anime:<id>`، وسينما `cinema:<IMDb>` (المسلسل بموسمه، والفيلم «movie»)
      const cinema = seriesRef?.startsWith('cinema:') ?? false;
      if (!seriesRef || !(seriesRef.startsWith('anime:') || cinema) || episode === null || !Number.isInteger(episode) || episode < 1 || episode > 100_000) return null;
      const seasonRaw = asNumber(p['season']);
      const season = cinema && seasonRaw !== null && Number.isInteger(seasonRaw) && seasonRaw >= 1 && seasonRaw <= 200 ? seasonRaw : null;
      const movie = cinema && p['movie'] === true;
      return [
        ...workStatements(db, {
          seriesRef,
          title: asString(p['seriesTitle'], 300),
          coverUrl: coverOf(p['coverUrl']),
          now,
          rev,
          unlessHiddenBy: userId,
        }),
        ...socialActivityStatements(db, {
          opId: op.opId,
          actorId: userId,
          verb: 'EPISODE_DONE',
          seriesRef,
          link: socialLinkFor({ kind: 'work', seriesRef }),
          payload: movie ? { movie: true } : season !== null ? { episode, season } : { episode },
          now,
          rev,
          eventId: `done:${userId}:${seriesRef}#${movie ? 'movie' : season !== null ? `s${season}` : ''}ep:${episode}`.slice(0, 250),
          completion: true,
        }),
      ];
    }

    // عين الفصل: علامة شخصية تُلغى بلمسة. لا تمسّ chapter_reads (إحصاء
    // القراءة الكاملة) ولا تُعلن شيئًا للأصدقاء.
    case 'chapter.mark': {
      const chapterKey = asString(p['chapterKey'], 200);
      const seriesRef = asString(p['seriesRef'], 200);
      const read = p['read'];
      if (!chapterKey || !seriesRef || typeof read !== 'boolean') return null;
      return [
        db
          .prepare(
            `INSERT INTO chapter_marks (user_id, chapter_key, series_ref, read, updated_at, rev)
             VALUES (?, ?, ?, ?, ?, ?)
             ON CONFLICT (user_id, chapter_key) DO UPDATE SET
               read = excluded.read,
               updated_at = MAX(chapter_marks.updated_at, excluded.updated_at),
               rev = excluded.rev`,
          )
          .bind(userId, chapterKey, seriesRef, read ? 1 : 0, pastOrNow(p['at'], now), rev),
      ];
    }

    /**
     * عين الفصل لكثير من الفصول دفعة واحدة: «قرأته كله»، «من ← إلى»، أو
     * «ألغِ التعليم». عبارة SQL واحدة مهما كثرت الفصول (`json_each`) — ألف
     * فصل ليست ألف عملية في الطابور ولا ألف عبارة عند الخادم. و`all` مع
     * `read: false` يمسح تعليم العمل كله بلا قائمة.
     */
    case 'chapter.markMany': {
      const seriesRef = asString(p['seriesRef'], 200);
      const read = p['read'];
      if (!seriesRef || typeof read !== 'boolean') return null;
      if (p['all'] === true && read === false) {
        return [
          db
            .prepare(
              `UPDATE chapter_marks SET read = 0, updated_at = ?, rev = ?
                WHERE user_id = ? AND series_ref = ? AND read = 1`,
            )
            .bind(now, rev, userId, seriesRef),
        ];
      }
      const keys = Array.isArray(p['keys'])
        ? [...new Set(p['keys'].map((k) => asString(k, 200)).filter((k): k is string => Boolean(k)))].slice(0, MAX_MARK_KEYS)
        : [];
      if (!keys.length) return null;
      return [
        db
          .prepare(
            `INSERT INTO chapter_marks (user_id, chapter_key, series_ref, read, updated_at, rev)
             SELECT ?, value, ?, ?, ?, ? FROM json_each(?) WHERE true
             ON CONFLICT (user_id, chapter_key) DO UPDATE SET
               read = excluded.read, updated_at = MAX(chapter_marks.updated_at, excluded.updated_at), rev = excluded.rev
             WHERE chapter_marks.read != excluded.read`,
          )
          .bind(userId, seriesRef, read ? 1 : 0, pastOrNow(p['at'], now), rev, JSON.stringify(keys)),
      ];
    }

    case 'usage.add': {
      const ms = clampUsageCredit(asNumber(p['activeMs']) ?? 0);
      if (ms <= 0) return null;
      const day = usageDay(p['day'], now);
      if (!day) return null;
      return [
        db
          .prepare(
            `INSERT INTO usage_daily (user_id, day, active_ms, rev)
             SELECT ?, ?, ?, ?
              WHERE NOT EXISTS (SELECT 1 FROM applied_ops WHERE op_id = ?)
             ON CONFLICT (user_id, day) DO UPDATE SET
               active_ms = usage_daily.active_ms + excluded.active_ms,
               rev = excluded.rev`,
          )
          .bind(userId, day, ms, rev, op.opId),
      ];
    }

    /** وقت المشاهدة في قسم غير المانجا (الأنمي من المشغّل). نفس سقف usage.add. */
    case 'usage.watch': {
      const ms = clampUsageCredit(asNumber(p['activeMs']) ?? 0);
      const section = p['section'];
      if (ms <= 0 || (section !== 'anime' && section !== 'cinema')) return null;
      const day = usageDay(p['day'], now);
      if (!day) return null;
      return [
        db
          .prepare(
            `INSERT INTO usage_sections (user_id, day, section, active_ms, rev)
             SELECT ?, ?, ?, ?, ?
              WHERE NOT EXISTS (SELECT 1 FROM applied_ops WHERE op_id = ?)
             ON CONFLICT (user_id, day, section) DO UPDATE SET
               active_ms = usage_sections.active_ms + excluded.active_ms,
               rev = excluded.rev`,
          )
          .bind(userId, day, section, ms, rev, op.opId),
      ];
    }

    case 'usage.work': {
      const seriesRef = asString(p['seriesRef'], 200);
      const section = p['section'];
      const ms = clampUsageCredit(asNumber(p['activeMs']) ?? 0);
      if (!seriesRef || ms <= 0 || !['manga', 'anime', 'cinema'].includes(String(section))) return null;
      if ((section === 'anime') !== seriesRef.startsWith('anime:')) return null;
      return [db.prepare(
        `INSERT INTO work_insights (user_id, series_ref, section, series_title, cover_url, active_ms, updated_at)
         SELECT ?, ?, ?, ?, ?, ?, ? WHERE NOT EXISTS (SELECT 1 FROM applied_ops WHERE op_id = ?)
         ON CONFLICT (user_id, series_ref) DO UPDATE SET
           active_ms = work_insights.active_ms + excluded.active_ms,
           series_title = COALESCE(excluded.series_title, work_insights.series_title),
           cover_url = COALESCE(excluded.cover_url, work_insights.cover_url),
           updated_at = excluded.updated_at`,
      ).bind(userId, seriesRef, section, asString(p['seriesTitle'], 300), coverOf(p['coverUrl']), ms, now, op.opId)];
    }

    case 'library.add': {
      const seriesRef = asString(p['seriesRef'], 200);
      if (!seriesRef) return null;
      return [
        ...workStatements(db, {
          seriesRef,
          title: asString(p['seriesTitle'], 300),
          coverUrl: coverOf(p['coverUrl']),
          sourceId: asString(p['sourceId'], 120),
          now,
          rev,
        }),
        db
          .prepare(
            `INSERT INTO library (user_id, series_ref, series_title, cover_url, source_id, added_at, removed, rev)
             VALUES (?, ?, ?, ?, ?, ?, 0, ?)
             ON CONFLICT (user_id, series_ref) DO UPDATE SET
               series_title = COALESCE(excluded.series_title, library.series_title),
               cover_url = COALESCE(excluded.cover_url, library.cover_url),
               removed = 0,
               rev = excluded.rev`,
          )
          .bind(
            userId,
            seriesRef,
            asString(p['seriesTitle'], 300),
            coverOf(p['coverUrl']),
            asString(p['sourceId'], 120),
            pastOrNow(p['at'], now),
            rev,
          ),
        ...(isNews(p['at'], now) ? socialActivityStatements(db, {
          opId: op.opId,
          actorId: userId,
          verb: 'LIBRARY_ADD',
          seriesRef,
          link: socialLinkFor({ kind: 'work', seriesRef }),
          payload: { title: asString(p['seriesTitle'], 300) },
          now,
          rev,
        }) : []),
      ];
    }

    case 'library.remove': {
      const seriesRef = asString(p['seriesRef'], 200);
      if (!seriesRef) return null;
      // شاهد قبر: الحذف يجب أن يُزامَن، وإلا عاد العمل عند أول مزامنة
      return [
        db
          .prepare(
            `INSERT INTO library (user_id, series_ref, added_at, removed, rev)
             VALUES (?, ?, ?, 1, ?)
             ON CONFLICT (user_id, series_ref) DO UPDATE SET removed = 1, rev = excluded.rev`,
          )
          .bind(userId, seriesRef, now, rev),
      ];
    }

    // «أكملته»: جدول مستقل، والوصف يرافقه كما يرافق القوائم
    case 'completed.set': {
      const seriesRef = asString(p['seriesRef'], 200);
      if (!seriesRef) return null;
      return [
        ...workStatements(db, {
          seriesRef,
          title: asString(p['seriesTitle'], 300),
          coverUrl: coverOf(p['coverUrl']),
          sourceId: asString(p['sourceId'], 120),
          now,
          rev,
        }),
        db
          .prepare(
            `INSERT INTO completions (user_id, series_ref, member, updated_at, rev)
             VALUES (?, ?, ?, ?, ?)
             ON CONFLICT (user_id, series_ref) DO UPDATE SET
               member = excluded.member, updated_at = MAX(completions.updated_at, excluded.updated_at), rev = excluded.rev`,
          )
          .bind(userId, seriesRef, p['member'] === false ? 0 : 1, pastOrNow(p['at'], now), rev),
      ];
    }

    case 'favorite.set':
    case 'readLater.set':
    case 'top.set': {
      const seriesRef = asString(p['seriesRef'], 200);
      if (!seriesRef) return null;
      // `top.set` هي «أفضل 5» (§9). تمرّ بنفس مسار المجموعات بقصد: نفس
      // الموضع ونفس `collection.reorder` ونفس وصف العمل — لا نظام موازٍ.
      const kind =
        op.kind === 'favorite.set' ? 'favorite' : op.kind === 'top.set' ? 'top' : 'read_later';
      // نوع المجموعة من طبقة المجال: قائمة مغلقة، فلا يخلق عميل قديم نوعًا
      // ثالثًا لا تعرفه أي شاشة
      if (!isCollectionKind(kind)) return null;
      const member = p['member'] === false ? 0 : 1;
      return [
        // الوصف يرافق العضوية: بلا هذا لا يوجد عنوان ولا غلاف لعمل أُضيف
        // للمفضلة من صفحته، فتعرض الشاشة معرّفًا خامًا
        ...workStatements(db, {
          seriesRef,
          title: asString(p['seriesTitle'], 300),
          coverUrl: coverOf(p['coverUrl']),
          sourceId: asString(p['sourceId'], 120),
          now,
          rev,
        }),
        db
          .prepare(
            `INSERT INTO collections (user_id, kind, series_ref, member, position, updated_at, rev)
             VALUES (?, ?, ?, ?, ?, ?, ?)
             ON CONFLICT (user_id, kind, series_ref) DO UPDATE SET
               member = excluded.member,
               -- الموضع لا يُمحى بعملية لا تحمله: إعادة الإضافة لا تفقد الترتيب
               position = COALESCE(excluded.position, collections.position),
               updated_at = MAX(collections.updated_at, excluded.updated_at),
               rev = excluded.rev`,
          )
          .bind(userId, kind, seriesRef, member, asNumber(p['position']), pastOrNow(p['at'], now), rev),
        ...(op.kind === 'favorite.set' && member === 1 && isNews(p['at'], now)
          ? socialActivityStatements(db, {
              opId: op.opId,
              actorId: userId,
              verb: 'FAVORITED',
              seriesRef,
              link: socialLinkFor({ kind: 'work', seriesRef }),
              now,
              rev,
            })
          : []),
      ];
    }

    /**
     * ترتيب المجموعة.
     *
     * الترتيب الكامل يصل مرة واحدة (`order: [seriesRef, ...]`) لا حركة عنصر:
     * حركتان من جهازين تتشابكان، أما ترتيب كامل فآخر واحد يفوز ويبقى مفهومًا.
     */
    case 'collection.reorder': {
      const kind = asString(p['kind'], 20);
      const order = Array.isArray(p['order']) ? p['order'] : null;
      if (!kind || !isCollectionKind(kind) || !order || order.length > 100) return null;
      // السقف 100 لا 500: كل مرجع جملة `UPDATE` في نفس الدفعة الذرّية. لا
      // نقتطع الطلب بصمت: تطبيق أول 100 ثم إقرار العملية يفقد بقية الترتيب.
      const refs = order
        .map((value) => asString(value, 200))
        .filter((value): value is string => value !== null);
      if (refs.length === 0) return null;
      return refs.map((seriesRef, position) =>
        db
          .prepare(
            `UPDATE collections SET position = ?, updated_at = ?, rev = ?
              WHERE user_id = ? AND kind = ? AND series_ref = ?`,
          )
          .bind(position, now, rev, userId, kind, seriesRef),
      );
    }

    case 'rating.set': {
      const seriesRef = asString(p['seriesRef'], 200);
      const score = asNumber(p['score']);
      if (!seriesRef || score === null || score < 0 || score > 10) return null;
      return [
        db
          .prepare(
            `INSERT INTO ratings (user_id, series_ref, score, updated_at, rev)
             VALUES (?, ?, ?, ?, ?)
             ON CONFLICT (user_id, series_ref) DO UPDATE SET
               score = excluded.score, updated_at = MAX(ratings.updated_at, excluded.updated_at), rev = excluded.rev`,
          )
          .bind(userId, seriesRef, score, pastOrNow(p['at'], now), rev),
        ...(isNews(p['at'], now) ? socialActivityStatements(db, {
          opId: op.opId,
          actorId: userId,
          verb: 'RATED_WORK',
          seriesRef,
          link: socialLinkFor({ kind: 'work', seriesRef }),
          payload: { score },
          now,
          rev,
        }) : []),
      ];
    }

    case 'comment.add': {
      const seriesRef = asString(p['seriesRef'], 200);
      const body = asString(p['body'], 4000);
      if (!seriesRef || !body) return null;
      const parentId = asString(p['parentId'], 80);
      const parent = parentId ? ctx.comments?.[parentId] : undefined;
      // بعد restore قد يشير الطابور إلى أب لم يعد موجودًا؛ أو قد يرسل عميل
      // معطوب parent من عمل آخر. في الحالتين نعزل هذه العملية وحدها.
      if (parentId && (!parent || parent.seriesRef !== seriesRef)) return null;
      const link = socialLinkFor({ kind: 'comment', seriesRef, commentId: op.opId });
      // الحرق قرار الكاتب وحده، ويُقرأ صريحًا: أي شيء غير `true` ليس حرقًا
      const spoiler = isSpoiler(p['spoiler']);
      const statements: D1PreparedStatement[] = [
        db
          .prepare(
            `INSERT INTO comments
               (id, author_id, series_ref, chapter_ref, parent_id, body, spoiler, created_at, deleted, rev)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?)
             ON CONFLICT (id) DO NOTHING`,
          )
          .bind(
            op.opId,
            userId,
            seriesRef,
            asString(p['chapterRef'], 200),
            parentId,
            body,
            spoiler ? 1 : 0,
            now,
            rev,
          ),
        ...socialActivityStatements(db, {
          opId: op.opId,
          actorId: userId,
          verb: 'COMMENTED',
          seriesRef,
          targetUserId: parent && parent.authorId !== userId ? parent.authorId : null,
          link,
          payload: {
            commentId: op.opId,
            chapterRef: asString(p['chapterRef'], 200),
            parentId,
          },
          now,
          rev,
        }),
      ];

      if (parent && parent.authorId !== userId) {
        statements.push(
          ...notificationStatements(db, {
            opId: op.opId,
            kind: 'COMMENT_REPLY',
            recipients: [parent.authorId],
            actorId: userId,
            seriesRef,
            // الإشعار لا زرّ كشف فيه، فلا يحمل نصّ تعليق محروق أبدًا: صفّ
            // الإشعار يُكتب بلا نصٍّ من أصله، لا يُخفى في الواجهة
            body: fanoutBody({ body, spoiler }),
            link,
            now,
            rev,
          }),
        );
      }

      return statements;
    }

    case 'reaction.set': {
      const commentId = asString(p['commentId'], 80);
      const emoji = asString(p['emoji'], 16);
      if (!commentId || !emoji) return null;
      const comment = ctx.comments?.[commentId];
      // FK قديم بعد restore لا يجوز أن يسقط batch كاملة.
      if (!comment) return null;
      const active = p['active'] === false ? 0 : 1;
      const statements: D1PreparedStatement[] = [
        db
          .prepare(
            `INSERT INTO reactions (comment_id, user_id, emoji, active, rev)
             VALUES (?, ?, ?, ?, ?)
             ON CONFLICT (comment_id, user_id, emoji) DO UPDATE SET
               active = excluded.active, rev = excluded.rev`,
          )
          .bind(commentId, userId, emoji, active, rev),
      ];

      if (comment) {
        const link = socialLinkFor({
          kind: 'reaction',
          seriesRef: comment.seriesRef,
          commentId,
        });
        statements.push(
          ...socialActivityStatements(db, {
            opId: op.opId,
            actorId: userId,
            verb: 'REACTED',
            seriesRef: comment.seriesRef,
            targetUserId: comment.authorId !== userId ? comment.authorId : null,
            link,
            payload: { commentId, emoji, active: active === 1 },
            now,
            rev,
          }),
        );
        if (comment.authorId !== userId && active === 1) {
          statements.push(
            ...notificationStatements(db, {
              opId: op.opId,
              kind: 'REACTION',
              recipients: [comment.authorId],
              actorId: userId,
              seriesRef: comment.seriesRef,
              body: emoji,
              link,
              now,
              rev,
            }),
          );
        }
      }

      return statements;
    }

    case 'recommendation.send': {
      const seriesRef = asString(p['seriesRef'], 200);
      const toId = asString(p['toId'], 80);
      if (!seriesRef) return null;
      const audience = majlisAudience({ accounts: ctx.accounts, actorId: userId, toId, hiddenFrom: p['hiddenFrom'] });
      if (!audience) return null;
      const { recipients, hidden } = audience;
      const link = socialLinkFor({ kind: 'recommendation', seriesRef });
      const statements: D1PreparedStatement[] = [
        ...workStatements(db, {
          seriesRef,
          title: asString(p['seriesTitle'], 300),
          coverUrl: coverOf(p['coverUrl']),
          now,
          rev,
        }),
        db
          .prepare(
            `INSERT INTO recommendations
               (id, from_id, to_id, series_ref, series_title, cover_url, message, state, created_at, rev, born_rev,
                audience, hidden_json, chapter_label, chapter_number)
             VALUES (?, ?, ?, ?, ?, ?, ?, 'SENT', ?, ?, ?, ?, ?, ?, ?)
             ON CONFLICT (id) DO NOTHING`,
          )
          .bind(
            op.opId,
            userId,
            toId,
            seriesRef,
            asString(p['seriesTitle'], 300),
            coverOf(p['coverUrl']),
            asString(p['message'], 500),
            now,
            rev,
            rev,
            // لشخص بعينه: له ولمرسله وحدهما (قرار المالك، 30 ديسمبر 2026). بلا مستلم: للمجلس
            toId ? 'PRIVATE' : 'MAJLIS',
            JSON.stringify(hidden),
            // ترشيح فصلٍ بعينه («اقرأ الفصل 110»)، أو العمل كله إن غابا
            asString(p['chapterLabel'], 120),
            asNumber(p['chapterNumber']),
          ),
      ];

      for (const recipient of recipients) {
        statements.push(
          db
            .prepare(
              `INSERT INTO recommendation_recipients
                 (recommendation_id, user_id, state, intent, responded_at, rev)
               VALUES (?, ?, ?, NULL, NULL, ?)
               ON CONFLICT (recommendation_id, user_id) DO NOTHING`,
            )
            .bind(op.opId, recipient, 'PENDING', rev),
        );
      }

      // سجل النشاط لا يعرف الإخفاء: بثٌّ أُخفي عن أحد لا يُعلَن فيه، والمجلس
      // يقرأ التوصية نفسها بإخفائها
      statements.push(
        ...(hidden.length && !toId ? [] : socialActivityStatements(db, {
          opId: op.opId,
          actorId: userId,
          verb: 'RECOMMENDATION',
          seriesRef,
          targetUserId: toId,
          link,
          payload: { message: asString(p['message'], 500) },
          now,
          rev,
        })),
        ...notificationStatements(db, {
          opId: op.opId,
          kind: 'RECOMMENDATION',
          recipients,
          actorId: userId,
          seriesRef,
          body: asString(p['message'], 500),
          link,
          // فريم ومقطع وحلقة وعمل: لكل واحد كلمته في الإشعار، لا «رشّح لك» وحدها
          meta: { t: asString(p['seriesTitle'], 300), l: asString(p['chapterLabel'], 120) },
          now,
          rev,
        }),
      );
      return statements;
    }

    // «فريم»: صفحات من فصل لصديق واحد. مراجع لا صور — المستلم يجلبها من
    // المصدر بمحرّكه. لا «للجميع» هنا بخلاف التوصية: الفريم لقطةٌ لشخص.
    // تفاعل في المجلس. يُكتب فقط إن كان الهدف مرئيًّا لصاحب التفاعل (شرط
    // النطاق نفسه في SQL)، وصاحب الهدف يُبلَّغ — إلا أن يتفاعل مع نفسه.
    case 'majlis.react': {
      const targetKind = p['targetKind'];
      const targetId = asString(p['targetId'], 200);
      const emoji = p['emoji'] ?? null;
      if (!isMajlisTarget(targetKind) || !targetId) return null;
      if (emoji !== null && !isMajlisReaction(emoji)) return null;
      const visible = majlisVisible(targetKind, '?');
      const values = majlisViewerValues(targetKind, userId);
      const statements: D1PreparedStatement[] = [
        db
          .prepare(
            `INSERT INTO majlis_reactions (target_kind, target_id, user_id, emoji, updated_at, rev)
             SELECT ?, ?, ?, ?, ?, ?
              WHERE ${visible}
             ON CONFLICT (target_kind, target_id, user_id) DO UPDATE SET
               emoji = excluded.emoji, updated_at = excluded.updated_at, rev = excluded.rev`,
          )
          .bind(targetKind, targetId, userId, emoji, now, rev, targetId, ...values),
      ];
      if (emoji !== null) {
        statements.push(
          db
            .prepare(
              `INSERT INTO notifications
                 (id, user_id, kind, actor_id, series_ref, body, link, read, seen, created_at, rev)
               SELECT ?, owner, 'REACTION', ?, NULL, ?, ?, 0, 0, ?, ?
                 FROM (${MAJLIS_OWNER[targetKind]})
                WHERE owner != ? AND ${visible}
               ON CONFLICT (id) DO UPDATE SET
                 body = excluded.body, created_at = excluded.created_at, rev = excluded.rev,
                 -- نفس الرمز مرة ثانية ليس إشعارًا جديدًا: ما قرأته يبقى مقروءًا
                 read = CASE WHEN notifications.body IS excluded.body THEN notifications.read ELSE 0 END,
                 seen = CASE WHEN notifications.body IS excluded.body THEN notifications.seen ELSE 0 END
               WHERE notifications.body IS NOT excluded.body OR notifications.read = 0`,
            )
            // إشعار واحد لكل شخص على كل هدف: تغيير التفاعل يحدّثه ولا يكرّره
            .bind(
              `react:${targetKind}:${targetId}:${userId}`.slice(0, NOTIFICATION_ID_MAX),
              userId,
              emoji,
              `vantara://majlis/${targetKind}/${targetId}`,
              now,
              rev,
              targetId,
              userId,
              targetId,
              ...values,
            ),
        );
      }
      return statements;
    }

    /**
     * وصلت الرسالة جهازي (`seen: false`)، أو ظهرت أمامي (`seen: true`).
     *
     * لا يرجع للخلف ولا يلمس `rev` حين لا جديد: جهازٌ يعيد الإيصال عند كل
     * رسم لا يولّد فروقات لأحد. والمرسل لا يكتب إيصالًا على رسالته، ومن
     * أُخفيت عنه لا يكتب شيئًا (نفس شرط الرؤية في SQL).
     */
    case 'majlis.receipt': {
      const targetKind = p['targetKind'];
      const targetId = asString(p['targetId'], 200);
      if ((targetKind !== 'frame' && targetKind !== 'rec') || !targetId) return null;
      const seenAt = p['seen'] === true ? now : null;
      const visible = majlisVisible(targetKind, '?');
      return [
        db
          .prepare(
            `INSERT INTO majlis_receipts (target_kind, target_id, user_id, delivered_at, seen_at, rev)
             SELECT ?, ?, ?, ?, ?, ?
              WHERE ${visible}
                AND NOT EXISTS (SELECT 1 FROM (${MAJLIS_OWNER[targetKind]}) WHERE owner = ?)
             ON CONFLICT (target_kind, target_id, user_id) DO UPDATE SET
               delivered_at = COALESCE(majlis_receipts.delivered_at, excluded.delivered_at),
               seen_at = COALESCE(majlis_receipts.seen_at, excluded.seen_at),
               rev = excluded.rev
             WHERE majlis_receipts.seen_at IS NULL AND excluded.seen_at IS NOT NULL`,
          )
          .bind(targetKind, targetId, userId, now, seenAt, rev, targetId, ...majlisViewerValues(targetKind, userId), targetId, userId),
      ];
    }

    /**
     * دعوة Together: بطاقة في المجلس لمن اخترتهم فقط، مع إشعار لكل مدعو.
     * الغرفة نفسها أنشأها POST /v1/together/rooms، وهي التي تقرر من يدخل؛ هذه
     * البطاقة لا تمنح دخولًا. إعادة الإرسال لنفس الرمز تضيف مدعوين (المضيف وحده).
     */
    case 'together.invite': {
      const code = asString(p['code'], 6);
      if (!code || !/^[A-HJKMNP-Z2-9]{6}$/.test(code)) return null;
      const known = new Set(ctx.accounts);
      const raw = p['invitees'];
      const invitees = raw === '*'
        ? ['*']
        : Array.isArray(raw)
          ? [...new Set(raw.filter((id): id is string => typeof id === 'string' && known.has(id) && id !== userId))].slice(0, 9)
          : [];
      if (!invitees.length) return null;
      const media = (p['media'] ?? null) as Record<string, unknown> | null;
      const kind = media?.['kind'];
      if (kind !== 'anime' && kind !== 'cinema' && kind !== 'manga') return null;
      const mediaJson = JSON.stringify(media);
      if (mediaJson.length > 2000) return null;
      const mode = p['mode'] === 'free' ? 'free' : 'sync';
      const recipients = invitees[0] === '*' ? ctx.accounts.filter((id) => id !== userId) : invitees;
      const label = asString(media?.['label'], 200);
      return [
        db
          .prepare(
            `INSERT INTO together_invites (code, host_id, invitees_json, mode, kind, media_json, created_at, rev, born_rev)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
             ON CONFLICT (code) DO UPDATE SET invitees_json = excluded.invitees_json, rev = excluded.rev
              WHERE together_invites.host_id = excluded.host_id`,
          )
          .bind(code, userId, JSON.stringify(invitees), mode, kind, mediaJson, now, rev, rev),
        ...notificationStatements(db, {
          opId: op.opId,
          kind: 'TOGETHER',
          recipients,
          actorId: userId,
          seriesRef: asString(media?.['seriesRef'], 200),
          body: label,
          link: `#together=${code}`,
          now,
          rev,
        }),
      ];
    }

    /**
     * رسالة في المجلس: نص أو صوت، وقد تكون ردًّا على أي شيء فيه (رسالة، ترشيح،
     * فريم). المعرّف هو opId: إعادة الإرسال بعد انقطاع صفٌّ واحد. الصوت لا
     * يُقبل إلا ملفًّا رفعه المرسل نفسه وهو صوت فعلًا (من بايتاته).
     */
    case 'majlis.send': {
      const kind = p['kind'];
      const replyTo = asString(p['replyTo'], 160);
      if (replyTo && !/^(msg|rec|frame):[A-Za-z0-9:_.-]{1,150}$/.test(replyTo)) return null;
      if (kind === 'text') {
        const body = typeof p['body'] === 'string' ? p['body'].trim().slice(0, 4000) : '';
        if (!body) return null;
        return [
          db
            .prepare(
              `INSERT INTO majlis_messages (id, sender_id, kind, body, reply_to, created_at, rev, born_rev)
               VALUES (?, ?, 'text', ?, ?, ?, ?, ?)
               ON CONFLICT (id) DO NOTHING`,
            )
            .bind(op.opId, userId, body, replyTo, now, rev, rev),
          ...messageNotificationStatements(db, { messageId: op.opId, senderId: userId, accounts: ctx.accounts, preview: body, voice: false, now, rev }),
        ];
      }
      if (kind === 'voice') {
        const mediaKey = asString(p['mediaKey'], 64);
        const meta = (p['meta'] ?? {}) as Record<string, unknown>;
        const durationMs = asNumber(meta['durationMs']);
        if (!mediaKey || !isMediaHash(mediaKey) || durationMs === null || durationMs < 300 || durationMs > 300_000) return null;
        const wave = Array.isArray(meta['waveform'])
          ? (meta['waveform'] as unknown[]).slice(0, 48).map((v) => Math.max(0, Math.min(1, Math.round((Number(v) || 0) * 100) / 100)))
          : [];
        return [
          db
            .prepare(
              `INSERT INTO majlis_messages (id, sender_id, kind, body, reply_to, media_key, meta_json, created_at, rev, born_rev)
               SELECT ?, ?, 'voice', NULL, ?, ?, ?, ?, ?, ?
                WHERE EXISTS (
                  SELECT 1 FROM media m
                   WHERE m.hash = ? AND m.mime LIKE 'audio/%'
                     AND (m.owner_id = ? OR EXISTS (SELECT 1 FROM media_owners mo WHERE mo.hash = m.hash AND mo.user_id = ?))
                )
               ON CONFLICT (id) DO NOTHING`,
            )
            .bind(op.opId, userId, replyTo, mediaKey, JSON.stringify({ durationMs: Math.round(durationMs), waveform: wave }), now, rev, rev, mediaKey, userId, userId),
          ...messageNotificationStatements(db, { messageId: op.opId, senderId: userId, accounts: ctx.accounts, preview: null, voice: true, now, rev }),
        ];
      }
      // صورة أو GIF: ملف رفعه صاحبه نفسه، ومعها كلام إن كتبه. نسخة قديمة من التطبيق ترى الكلام وحده
      if (kind === 'image') {
        const mediaKey = asString(p['mediaKey'], 64);
        const meta = (p['meta'] ?? {}) as Record<string, unknown>;
        if (!mediaKey || !isMediaHash(mediaKey)) return null;
        const side = (v: unknown) => Math.min(20_000, Math.max(1, Math.round(Number(v) || 1)));
        const shape = { width: side(meta['width']), height: side(meta['height']), ...(meta['gif'] === true ? { gif: true } : {}) };
        const body = typeof p['body'] === 'string' ? p['body'].trim().slice(0, 4000) : '';
        return [
          db
            .prepare(
              `INSERT INTO majlis_messages (id, sender_id, kind, body, reply_to, media_key, meta_json, created_at, rev, born_rev)
               SELECT ?, ?, 'image', ?, ?, ?, ?, ?, ?, ?
                WHERE EXISTS (
                  SELECT 1 FROM media m
                   WHERE m.hash = ? AND m.mime LIKE 'image/%'
                     AND (m.owner_id = ? OR EXISTS (SELECT 1 FROM media_owners mo WHERE mo.hash = m.hash AND mo.user_id = ?))
                )
               ON CONFLICT (id) DO NOTHING`,
            )
            .bind(op.opId, userId, body || null, replyTo, mediaKey, JSON.stringify(shape), now, rev, rev, mediaKey, userId, userId),
          ...messageNotificationStatements(db, { messageId: op.opId, senderId: userId, accounts: ctx.accounts, preview: body || (shape.gif ? 'صورة متحركة' : 'صورة'), voice: false, now, rev }),
        ];
      }
      return null;
    }

    /**
     * الحذف ثلاث عمليات منفصلة لا تختلط:
     *   scope 'me'        إخفاء لدي: صفّ لي وحدي، لا يمسّ غيري أبدًا
     *   scope 'everyone'  حذف للجميع: صاحب الشيء، أو مالك المجلس (الشارة من
     *                     الخادم، لا من العميل) — والشرط في SQL نفسه
     * الحذف للجميع يفرّغ المحتوى ويترك شاهد قبر يصل كل جهاز. مكرّره لا يلمس rev.
     */
    case 'majlis.delete': {
      const target = asString(p['target'], 200);
      const match = target ? /^(msg|rec|frame|activity):(.+)$/.exec(target) : null;
      if (!target || !match) return null;
      const [, kind, id] = match as unknown as [string, string, string];
      if (p['scope'] === 'me') {
        return [
          db
            .prepare(
              `INSERT INTO majlis_hidden (user_id, target, hidden_at, rev) VALUES (?, ?, ?, ?)
               ON CONFLICT (user_id, target) DO NOTHING`,
            )
            .bind(userId, target, now, rev),
        ];
      }
      if (p['scope'] !== 'everyone') return null;
      const OWNER = ownerSql(ctx);
      if (kind === 'msg') {
        return [
          // الصوت المحذوف يُمسح ملفّه أيضًا، فلا يبقى رابطه يعمل
          db
            .prepare(
              `DELETE FROM media WHERE hash IN (
                 SELECT media_key FROM majlis_messages
                  WHERE id = ? AND deleted = 0 AND media_key IS NOT NULL AND (sender_id = ? OR ${OWNER}))
                 AND NOT EXISTS (SELECT 1 FROM majlis_messages m2 WHERE m2.media_key = media.hash AND m2.id != ?)`,
            )
            .bind(id, userId, userId, id),
          db
            .prepare(
              `UPDATE majlis_messages
                  SET deleted = CASE WHEN sender_id = ? THEN 1 ELSE 2 END, deleted_by = ?,
                      body = NULL, media_key = NULL, meta_json = '{}', rev = ?
                WHERE id = ? AND deleted = 0 AND (sender_id = ? OR ${OWNER})`,
            )
            .bind(userId, userId, rev, id, userId, userId),
          // معاينة الرسالة المحذوفة لا تبقى في إشعار أحد
          db
            .prepare(
              `UPDATE notifications SET body = 'حُذفت الرسالة', meta = json_set(CASE WHEN json_valid(meta) THEN meta ELSE '{}' END, '$.x', 1), rev = ?
                WHERE kind = 'MESSAGE' AND link = ? AND EXISTS (SELECT 1 FROM majlis_messages WHERE id = ? AND rev = ? AND deleted != 0)`,
            )
            .bind(rev, `vantara://majlis/msg/${id}`, id, rev),
        ];
      }
      if (kind === 'frame') {
        return [
          db
            .prepare(
              `UPDATE frames SET removed = 1, message = NULL, pages_json = '[]', rev = ?
                WHERE id = ? AND removed = 0 AND (from_id = ? OR ${OWNER})`,
            )
            .bind(rev, id, userId, userId),
        ];
      }
      if (kind === 'rec') {
        return [
          db
            .prepare(`UPDATE recommendations SET removed = 1, message = NULL, rev = ? WHERE id = ? AND removed = 0 AND (from_id = ? OR ${OWNER})`)
            .bind(rev, id, userId, userId),
        ];
      }
      return [
        db
          .prepare(`UPDATE activity SET removed = 1, payload = '{}', rev = ? WHERE id = ? AND removed = 0 AND (actor_id = ? OR ${OWNER})`)
          .bind(rev, id, userId, userId),
      ];
    }

    /** وصلتُ لهنا في المجلس: عدد غير المقروء فقط. لا يرجع للخلف. */
    case 'majlis.read': {
      const at = Math.min(asNumber(p['at']) ?? now, now);
      const minWindow = Math.max(0, now - 30 * 86_400_000);
      return [
        // Only messages after this member's old watermark (capped to recent 30 days & 200 rows)
        // are receipted so a new member's first open cannot flood receipts across full history.
        db.prepare(
          `INSERT INTO majlis_message_receipts (message_id, user_id, seen_at, rev)
           SELECT id, ?, ?, ? FROM (
             SELECT id, created_at FROM majlis_messages
              WHERE created_at >= MAX(COALESCE((SELECT read_at FROM majlis_reads WHERE user_id = ?), 0), ?)
                AND created_at <= ? AND sender_id <> ? AND deleted = 0 AND ${sinceJoined('majlis_messages.born_rev')}
              ORDER BY created_at DESC LIMIT 200
           ) ORDER BY created_at ASC
           ON CONFLICT (message_id, user_id) DO NOTHING`,
        ).bind(userId, now, rev, userId, minWindow, at, userId, userId),
        db
          .prepare(
            `INSERT INTO majlis_reads (user_id, read_at, rev) VALUES (?, ?, ?)
             ON CONFLICT (user_id) DO UPDATE SET read_at = excluded.read_at, rev = excluded.rev
             WHERE excluded.read_at > majlis_reads.read_at`,
          )
          .bind(userId, at, rev),
      ];
    }

    /**
     * «حذف العمل» من التطبيق كله: المالك وحده (الشارة من الخادم، لا من الجهاز). البصمات تُحسب في جهازه
     * (lib/removed-works.js) لأن هذه الدالة متزامنة؛ نتحقق من شكلها فقط، والعملية لا تُقبل إلا منه.
     */
    case 'work.remove': {
      const key = asString(p['key'], 200);
      const kind = p['kind'] === 'anime' || p['kind'] === 'cinema' || p['kind'] === 'manga' ? p['kind'] : null;
      const keys = Array.isArray(p['keys']) ? [...new Set(p['keys'].map((k) => asString(k, 200)).filter((k): k is string => Boolean(k)))].slice(0, 40) : [];
      const tokens = Array.isArray(p['tokens']) ? [...new Set(p['tokens'].filter((t): t is string => typeof t === 'string' && /^[0-9a-f]{16,64}$/.test(t)))].slice(0, 40) : [];
      if (!key || !kind || !tokens.length) return null;
      const owner = ownerSql(ctx);
      return [
        db
          .prepare(
            `INSERT INTO removed_works (key, kind, title, cover, keys_json, tokens_json, removed_by, removed_at, active, rev)
             SELECT ?, ?, ?, ?, ?, ?, ?, ?, 1, ? WHERE ${owner}
             ON CONFLICT (key) DO UPDATE SET kind = excluded.kind, title = excluded.title, cover = excluded.cover,
               keys_json = excluded.keys_json, tokens_json = excluded.tokens_json, removed_by = excluded.removed_by,
               removed_at = excluded.removed_at, active = 1, rev = excluded.rev`,
          )
          .bind(key, kind, asString(p['title'], 200), coverOf(p['cover'], 500), JSON.stringify(keys.length ? keys : [key]), JSON.stringify(tokens), userId, now, rev, userId),
        ...tokens.map((token) =>
          db
            .prepare(
              `INSERT INTO removed_work_tokens (token, work_key, active, rev) SELECT ?, ?, 1, ? WHERE ${owner}
               ON CONFLICT (token) DO UPDATE SET work_key = excluded.work_key, active = 1, rev = excluded.rev`,
            )
            .bind(token, key, rev, userId),
        ),
      ];
    }

    case 'work.restore': {
      const key = asString(p['key'], 200);
      if (!key) return null;
      const owner = ownerSql(ctx);
      return [
        db.prepare(`UPDATE removed_works SET active = 0, rev = ? WHERE key = ? AND active = 1 AND ${owner}`).bind(rev, key, userId),
        db.prepare(`UPDATE removed_work_tokens SET active = 0, rev = ? WHERE work_key = ? AND active = 1 AND ${owner}`).bind(rev, key, userId),
      ];
    }

    /** اسم المجلس وصورته: المالك وحده (الشارة من الخادم). */
    case 'majlis.meta': {
      const name = typeof p['name'] === 'string' ? p['name'].trim().slice(0, 40) : null;
      const avatarKey = asString(p['avatarKey'], 64);
      if (avatarKey && !isMediaHash(avatarKey)) return null;
      if (!name && !avatarKey) return null;
      return [
        db
          .prepare(
            `INSERT INTO majlis_meta (id, name, avatar_key, updated_by, updated_at, rev)
             SELECT 'main', ?, ?, ?, ?, ?
              WHERE ${ownerSql(ctx)}
             ON CONFLICT (id) DO UPDATE SET
               name = COALESCE(excluded.name, majlis_meta.name),
               avatar_key = COALESCE(excluded.avatar_key, majlis_meta.avatar_key),
               updated_by = excluded.updated_by, updated_at = excluded.updated_at, rev = excluded.rev`,
          )
          .bind(name, avatarKey, userId, now, rev, userId),
        db
          .prepare(
            `UPDATE server_bootstrap SET info_rev = info_rev + 1
              WHERE id = 1 AND ${ownerSql(ctx)}`,
          )
          .bind(userId),
      ];
    }

    case 'frame.send': {
      // `toId` غائب = الجميع. والفريم يظهر في المجلس إلا لمن أُخفي عنه
      const toId = asString(p['toId'], 80);
      const sourceId = asString(p['sourceId'], 200);
      const work = frameWork(p['work']);
      const chapter = frameChapter(p['chapter']);
      const pages = normalizeFramePages(p['pages']);
      if (!sourceId || !work || !chapter || !pages) return null;
      const audience = majlisAudience({ accounts: ctx.accounts, actorId: userId, toId, hiddenFrom: p['hiddenFrom'] });
      if (!audience) return null;
      const { recipients, hidden } = audience;
      const link = frameLinkFor(op.opId);
      const message = asString(p['message'], 500);
      return [
        db
          .prepare(
            `INSERT INTO frames
               (id, from_id, to_id, source_id, series_title, chapter_label, cover_url,
                work_json, chapter_json, pages_json, message, created_at, rev, born_rev, audience, hidden_json, broadcast)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
             ON CONFLICT (id) DO NOTHING`,
          )
          .bind(
            op.opId,
            userId,
            // البثّ: `to_id` هو المرسل (القيد NOT NULL باقٍ)، و`broadcast` يقول «للجميع»
            toId ?? userId,
            sourceId,
            work.title,
            chapter.name,
            work.thumbnailUrl,
            JSON.stringify(work),
            JSON.stringify(chapter),
            JSON.stringify(pages),
            message,
            now,
            rev,
            rev,
            toId ? 'PRIVATE' : 'MAJLIS',
            JSON.stringify(hidden),
            toId ? 0 : 1,
          ),
        ...notificationStatements(db, {
          opId: op.opId,
          kind: 'FRAME',
          recipients,
          actorId: userId,
          body: message ?? work.title,
          link,
          now,
          rev,
        }),
      ];
    }

    case 'recommendation.respond': {
      const recommendationId = asString(p['recommendationId'], 80);
      const state = asString(p['state'], 20);
      const intent = asString(p['intent'], 32);
      if (!recommendationId || !state || !isRecommendationState(state) || state === 'PENDING') {
        return null;
      }
      if (intent && !isRecommendationIntent(intent)) return null;
      if (state === 'REJECTED' && intent) return null;

      const statements: D1PreparedStatement[] = [
        db
          .prepare(
            `UPDATE recommendation_recipients
                SET state = ?,
                    intent = CASE WHEN ? IS NULL THEN intent ELSE ? END,
                    responded_at = COALESCE(responded_at, ?),
                    rev = ?
              WHERE recommendation_id = ? AND user_id = ?
                AND (state = 'PENDING' OR (state = 'ACCEPTED' AND ? = 'ACCEPTED'))
                AND NOT EXISTS (SELECT 1 FROM applied_ops WHERE op_id = ?)`,
          )
          .bind(
            state,
            intent,
            intent,
            now,
            rev,
            recommendationId,
            userId,
            state,
            op.opId,
          ),
      ];

      if (state === 'ACCEPTED' && intent === 'WATCH_LATER') {
        statements.push(
          db
            .prepare(
              `INSERT INTO collections (user_id, kind, series_ref, member, position, updated_at, rev)
               SELECT ?, ?, r.series_ref, 1, NULL, ?, ?
                 FROM recommendation_recipients rr
                 JOIN recommendations r ON r.id = rr.recommendation_id
                WHERE rr.recommendation_id = ?
                  AND rr.user_id = ?
                  AND rr.state = 'ACCEPTED'
                  AND rr.intent = 'WATCH_LATER'
                  AND NOT EXISTS (SELECT 1 FROM applied_ops WHERE op_id = ?)
               ON CONFLICT (user_id, kind, series_ref) DO UPDATE SET
                 member = 1,
                 updated_at = excluded.updated_at,
                 rev = excluded.rev`,
            )
            .bind(
              userId,
              'read_later',
              now,
              rev,
              recommendationId,
              userId,
              op.opId,
            ),
        );
      }

      return statements;
    }

    case 'activity.delivered': {
      const eventId = asString(p['eventId'], 100);
      if (!eventId) return null;
      return [
        db
          .prepare(
            `UPDATE activity_receipts
                SET delivered_at = COALESCE(delivered_at, ?), rev = ?
              WHERE event_id = ? AND user_id = ?
                AND NOT EXISTS (SELECT 1 FROM applied_ops WHERE op_id = ?)`,
          )
          .bind(now, rev, eventId, userId, op.opId),
      ];
    }

    case 'activity.seen': {
      const eventId = asString(p['eventId'], 100);
      if (!eventId) return null;
      return [
        db
          .prepare(
            `UPDATE activity_receipts
                SET delivered_at = COALESCE(delivered_at, ?),
                    seen_at = COALESCE(seen_at, ?),
                    rev = ?
              WHERE event_id = ? AND user_id = ?
                AND NOT EXISTS (SELECT 1 FROM applied_ops WHERE op_id = ?)`,
          )
          .bind(now, now, rev, eventId, userId, op.opId),
      ];
    }

    /**
     * فتح الإشعار.
     *
     * القراءة تعني العرض ضمنًا، فتُكتب `seen` معها: بلا ذلك يبقى صفٌّ مقروء
     * بلا «عُرض»، ومزامنة جهاز آخر تراه «وصل الآن» فتُظهر تنبيهه من جديد.
     * ولا تُنقص أبدًا: `MAX` يحمي من إقرار متأخر يرجع بالحالة للخلف.
     */
    case 'notification.read': {
      // بطول ما يُنشأ به (حتى 250): معرّف تفاعلٍ على نشاط ≈ 97 حرفًا، وقصّه
      // يجعل التحديث لا يطابق شيئًا فيرجع الإشعار غير مقروء بصمت
      const id = asString(p['id'], NOTIFICATION_ID_MAX);
      if (!id) return null;
      return [
        db
          .prepare(
            `UPDATE notifications SET read = 1, seen = 1, rev = ?
              WHERE id = ? AND user_id = ?`,
          )
          .bind(rev, id, userId),
      ];
    }

    /**
     * عُرض التنبيه الجانبي، أو فُتح الصندوق.
     *
     * منفصل عن القراءة بقصد: العرض ليس قراءة. بلا هذه العملية يتكرر التنبيه
     * عند كل مزامنة، أو نضطر لاعتبار العرض قراءةً فيختفي غير المقروء بلا أن
     * يفتحه أحد. `MAX` كي لا يُرجع `seen` متأخرٌ صفًّا صار مقروءًا.
     */
    case 'notification.seen': {
      const id = asString(p['id'], NOTIFICATION_ID_MAX);
      if (!id) return null;
      return [
        db
          .prepare(
            `UPDATE notifications SET seen = 1, rev = ?
              WHERE id = ? AND user_id = ? AND seen = 0`,
          )
          .bind(rev, id, userId),
      ];
    }

    /**
     * فتحتُ عملًا أو قرأت فيه. العنوان والفصل آخر ما وصل، والوقت لا يرجع:
     * جهازٌ متأخر يرسل فتحة أقدم لا يُنزل العمل في السجل. وفتحةٌ بعد الحذف
     * تعيده، كأي فتحة جديدة.
     */
    case 'view.add': {
      const seriesRef = asString(p['seriesRef'], 200);
      if (!seriesRef) return null;
      const title = asString(p['seriesTitle'], 300);
      const coverUrl = coverOf(p['coverUrl']);
      const at = Math.min(asNumber(p['at']) ?? now, now);
      return [
        ...workStatements(db, { seriesRef, title, coverUrl, now, rev, unlessHiddenBy: userId }),
        db
          .prepare(
            `INSERT INTO work_views
               (user_id, series_ref, series_title, cover_url, chapter_label, chapter_number, viewed_at, removed, rev,
                social_at, published)
             SELECT ?, ?, ?, ?, ?, ?, ?, 0, ?,
                    CASE WHEN ${sqlHidesCurrent(now)} THEN ? ELSE NULL END,
                    CASE WHEN ${sqlHidesCurrent(now)} THEN 0 ELSE 1 END
             ON CONFLICT (user_id, series_ref) DO UPDATE SET
               -- أخفى عمله الحالي: الأصدقاء يبقون على ما رأوه، والجديد بعد ساعة
               social_at = excluded.social_at,
               published = CASE WHEN excluded.social_at IS NULL THEN 1 ELSE work_views.published END,
               series_title = COALESCE(excluded.series_title, work_views.series_title),
               cover_url = COALESCE(excluded.cover_url, work_views.cover_url),
               chapter_label = COALESCE(excluded.chapter_label, work_views.chapter_label),
               chapter_number = COALESCE(excluded.chapter_number, work_views.chapter_number),
               viewed_at = MAX(work_views.viewed_at, excluded.viewed_at),
               removed = CASE WHEN excluded.viewed_at > work_views.viewed_at THEN 0 ELSE work_views.removed END,
               rev = excluded.rev`,
          )
          .bind(
            userId,
            seriesRef,
            title && !/^ext:/i.test(title) ? title : null,
            coverUrl,
            asString(p['chapterLabel'], 120),
            asNumber(p['chapterNumber']),
            at,
            rev,
            userId,
            now + SOCIAL_GRACE_MS,
            userId,
          ),
        db.prepare(
          `INSERT INTO public_work_views
             (user_id, series_ref, series_title, cover_url, chapter_label, chapter_number, viewed_at, removed, rev, social_at, published)
           SELECT ?, ?, ?, ?, ?, ?, ?, 0, ?,
                  CASE WHEN ${sqlHidesCurrent(now)} THEN ? ELSE NULL END,
                  CASE WHEN ${sqlHidesCurrent(now)} THEN 0 ELSE 1 END
            WHERE ${SQL_SHARES_HISTORY}
           ON CONFLICT (user_id, series_ref) DO UPDATE SET
             social_at = excluded.social_at,
             published = CASE WHEN excluded.social_at IS NULL THEN 1 ELSE public_work_views.published END,
             series_title = COALESCE(excluded.series_title, public_work_views.series_title),
             cover_url = COALESCE(excluded.cover_url, public_work_views.cover_url),
             chapter_label = COALESCE(excluded.chapter_label, public_work_views.chapter_label),
             chapter_number = COALESCE(excluded.chapter_number, public_work_views.chapter_number),
             viewed_at = MAX(public_work_views.viewed_at, excluded.viewed_at),
             removed = CASE WHEN excluded.viewed_at > public_work_views.viewed_at THEN 0 ELSE public_work_views.removed END,
             rev = excluded.rev`,
        ).bind(
          userId, seriesRef, title && !/^ext:/i.test(title) ? title : null, coverUrl,
          asString(p['chapterLabel'], 120), asNumber(p['chapterNumber']), at, rev,
          userId, now + SOCIAL_GRACE_MS, userId, userId,
        ),
      ];
    }

    case 'view.remove': {
      const seriesRef = asString(p['seriesRef'], 200);
      if (!seriesRef) return null;
      return [
        db
          .prepare(
            `INSERT INTO work_views (user_id, series_ref, viewed_at, removed, rev, social_at, published)
             VALUES (?, ?, ?, 1, ?, -1, 0)
             ON CONFLICT (user_id, series_ref) DO UPDATE SET
               removed = 1,
               viewed_at = MAX(work_views.viewed_at, excluded.viewed_at),
               -- ما لم يُنشر قط لا يصلهم أبدًا، حتى شاهد قبره. وما رأوه يُسحب منهم
               -- بلا الفصل الأخير (قد يكون من فترة الإخفاء)
               social_at = CASE WHEN work_views.published = 1 THEN NULL ELSE -1 END,
               chapter_label = CASE WHEN work_views.published = 1 AND work_views.social_at IS NOT NULL THEN NULL ELSE work_views.chapter_label END,
               chapter_number = CASE WHEN work_views.published = 1 AND work_views.social_at IS NOT NULL THEN NULL ELSE work_views.chapter_number END,
               rev = excluded.rev`,
          )
          .bind(userId, seriesRef, now, rev),
        db.prepare(
          `UPDATE public_work_views
              SET removed = 1, viewed_at = MAX(viewed_at, ?),
                  social_at = CASE WHEN published = 1 THEN NULL ELSE -1 END,
                  chapter_label = CASE WHEN social_at IS NOT NULL THEN NULL ELSE chapter_label END,
                  chapter_number = CASE WHEN social_at IS NOT NULL THEN NULL ELSE chapter_number END,
                  rev = ?
            WHERE user_id = ? AND series_ref = ?`,
        ).bind(now, rev, userId, seriesRef),
        // وإنهاء فصوله المعلّق في المهلة لا يُنشر أيضًا: لا يعرفون ما كان
        db
          .prepare('UPDATE activity SET social_at = -1, rev = ? WHERE actor_id = ? AND series_ref = ? AND social_at > 0')
          .bind(rev, userId, seriesRef),
      ];
    }

    /**
     * وصف العمل ونسخه في المصادر، من جهاز فتحه.
     *
     * النسخ تُدمج لا تُستبدل: جهازٌ عرف ثلاث نسخ وآخر عرف خمسًا غيرها يبنيان
     * معًا قائمة واحدة، والمصدر نفسه يأخذ آخر ما وصل عنه. `json_each` يفكّ
     * القائمتين في SQL نفسه، فلا قراءة قبل الكتابة ولا سباق بين جهازين.
     */
    case 'work.cover.repair': {
      const seriesRef = asString(p['seriesRef'], 200);
      const expected = asString(p['expectedCover'], 600);
      const cover = coverOf(p['coverUrl']);
      const sourceId = asString(p['sourceId'], 120);
      if (!seriesRef || !/^ext:[^\x00-\x1f|]+$/.test(seriesRef) || !expected || !cover || !/^https?:\/\//i.test(cover) || expected === cover) return null;
      // Only a verified fallback may replace the exact broken canonical URL.
      // A delayed repair from another device cannot undo a newer successful repair.
      return [db.prepare('UPDATE works SET cover_url = ?, source_id = COALESCE(?, source_id), updated_at = MAX(updated_at, ?), rev = ? WHERE series_ref = ? AND cover_url = ?')
        .bind(cover, sourceId, now, rev, seriesRef, expected)];
    }

    case 'work.describe': {
      const seriesRef = asString(p['seriesRef'], 200);
      if (!seriesRef) return null;
      const title = asString(p['title'], 300);
      const coverUrl = coverOf(p['coverUrl']);
      const editions = workEditions(p['editions']);
      if (!title && !coverUrl && !editions) return null;
      const statements = [
        ...workStatements(db, { seriesRef, title, coverUrl, sourceId: editions?.[0]?.sourceId ?? null, now, rev }),
      ];
      if (editions) {
        const incoming = JSON.stringify(editions);
        statements.push(
          db
            .prepare(
              `UPDATE works SET
                 editions_json = (
                   SELECT json_group_array(json(value)) FROM (
                     SELECT value FROM json_each(?)
                     UNION ALL
                     SELECT old.value FROM json_each(COALESCE(works.editions_json, '[]')) AS old
                      WHERE json_extract(old.value, '$.sourceId') NOT IN (
                        SELECT json_extract(value, '$.sourceId') FROM json_each(?)
                      )
                     LIMIT ${MAX_WORK_EDITIONS}
                   )
                 ),
                 updated_at = MAX(updated_at, ?),
                 rev = ?
               WHERE series_ref = ?`,
            )
            .bind(incoming, incoming, now, rev, seriesRef),
        );
      }
      return statements;
    }

    case 'activity.add': {
      // Deprecated compatibility op. handleOps settles it as skipped so an old
      // APK drains its queue, but client-authored activity is never published.
      return null;
    }

    default:
      return conversationStatements(op, userId, rev, now, db) ?? null;
  }
}

/** التعديلات التي تحتاج قراءة قبل الكتابة: rev لكل حقل مخزّن كـJSON. */
const FIELD_MERGE_KINDS = new Set(['profile.patch', 'settings.patch']);
/** عميل قديم قد يرسلها؛ تُصرَّف بلا نشر لأن النشاط يولّده الخادم فقط. */
const DEPRECATED_NOOP_KINDS = new Set(['activity.add']);

/** العمليات التي تحتاج قائمة الحسابات (بثّ لكل المستلمين). */
const ACCOUNT_AWARE_KINDS = new Set([
  'together.invite',
  'recommendation.send',
  'frame.send',
  'majlis.send',
]);

/** بلاغات العضو الواحد في اليوم (UTC). التطبيق يقف عنده قبل الإرسال (v35/problem-report.js)، وهذا للعميل المعدّل. */
const REPORTS_PER_DAY = 10;
/** معرّف إشعار البلاغ يبدأ بصاحبه ويومه: العدّ مدى في المفتاح الأساسي، لا مسح جدول. */
const reportPrefix = (userId: string, now: number) => `report:${userId}:${Math.floor(now / 86_400_000)}`;

async function reportContext(reports: readonly IncomingOp[], env: Env, userId: string, now: number): Promise<NonNullable<OpContext['reports']>> {
  const owners = (await env.DB.prepare("SELECT user_id FROM accounts WHERE badge = 'owner' AND lifecycle = 'ACTIVE'").all<{ user_id: string }>()).results.map((r) => r.user_id);
  const prefix = reportPrefix(userId, now);
  const today = await env.DB.prepare('SELECT COUNT(*) AS n FROM notifications WHERE id >= ? AND id < ?').bind(`${prefix}:`, `${prefix};`).first<{ n: number }>();
  const left = REPORTS_PER_DAY - Math.ceil(Number(today?.n ?? 0) / Math.max(1, owners.length));
  return { owners, allowed: new Set(reports.slice(0, Math.max(0, left)).map((op) => op.opId)) };
}

async function allAccountIds(env: Env): Promise<string[]> {
  const { results } = await env.DB.prepare("SELECT user_id FROM accounts WHERE lifecycle = 'ACTIVE' AND suspended_at IS NULL").all<{ user_id: string }>();
  return results.map((row) => row.user_id);
}

/**
 * يجمع metadata خارجية تحتاجها ترجمة العمليات قبل بناء الدفعة الذرّية.
 *
 * لا query لكل عملية: مراجع التعليقات تُنزع تكراراتها وتُقرأ على دفعات صغيرة
 * حتى لا نصنع IN clause ضخمة. العمليات التي لا تشير إلى تعليق لا تلمس الجدول.
 */
export async function invalidRecommendationResponses(
  ops: readonly IncomingOp[],
  userId: string,
  env: Env,
): Promise<Set<string>> {
  const ids: string[] = [];
  const seen = new Set<string>();

  for (const op of ops) {
    if (op.kind !== 'recommendation.respond') continue;
    const id = asString(op.payload['recommendationId'], 80);
    if (!id || seen.has(id)) continue;
    seen.add(id);
    ids.push(id);
  }

  if (ids.length === 0) return new Set();

  const rows = new Map<string, string | null>();
  const CHUNK = 90;
  for (let offset = 0; offset < ids.length; offset += CHUNK) {
    const chunk = ids.slice(offset, offset + CHUNK);
    const placeholders = chunk.map(() => '?').join(', ');
    const { results } = await env.DB.prepare(
      `SELECT r.id, rr.user_id AS recipient_user_id
         FROM recommendations r
         LEFT JOIN recommendation_recipients rr
           ON rr.recommendation_id = r.id
          AND rr.user_id = ?
        WHERE r.id IN (${placeholders})`,
    )
      .bind(userId, ...chunk)
      .all<{ id: string; recipient_user_id: string | null }>();

    for (const row of results) rows.set(row.id, row.recipient_user_id);
  }

  const invalid = new Set<string>();
  for (const op of ops) {
    if (op.kind !== 'recommendation.respond') continue;
    const id = asString(op.payload['recommendationId'], 80);
    if (!id || !rows.has(id) || rows.get(id) !== userId) invalid.add(op.opId);
  }
  return invalid;
}

export async function loadOpContext(
  ops: readonly IncomingOp[],
  env: Env,
  userId = '',
  now = Date.now(),
): Promise<OpContext> {
  const needsAccounts = ops.some((op) => ACCOUNT_AWARE_KINDS.has(op.kind));
  const accounts = needsAccounts ? await allAccountIds(env) : [];
  const sent = ops.filter((op) => op.kind === 'report.send');
  const reports = sent.length ? { reports: await reportContext(sent, env, userId, now) } : {};

  const commentIds = new Set<string>();
  for (const op of ops) {
    if (op.kind === 'reaction.set') {
      const id = asString(op.payload['commentId'], 80);
      if (id) commentIds.add(id);
    } else if (op.kind === 'comment.add') {
      const id = asString(op.payload['parentId'], 80);
      if (id) commentIds.add(id);
    }
  }

  if (commentIds.size === 0) return { accounts, ...reports };

  const comments: Record<string, { authorId: string; seriesRef: string }> = Object.create(null);
  const ids = [...commentIds];
  const CHUNK = 90;

  for (let offset = 0; offset < ids.length; offset += CHUNK) {
    const chunk = ids.slice(offset, offset + CHUNK);
    const placeholders = chunk.map(() => '?').join(', ');
    const { results } = await env.DB.prepare(
      `SELECT id, author_id, series_ref FROM comments WHERE id IN (${placeholders})`,
    )
      .bind(...chunk)
      .all<{ id: string; author_id: string; series_ref: string }>();

    for (const row of results) {
      comments[row.id] = { authorId: row.author_id, seriesRef: row.series_ref };
    }
  }

  return { accounts, comments, ...reports };
}

const PROFILE_COLUMNS: Record<string, string> = {
  displayName: 'display_name',
  avatarKey: 'avatar_key',
  bannerKey: 'banner_key',
  bio: 'bio',
  accent: 'accent',
  backgroundColor: 'background_color',
  backgroundGradient: 'background_gradient',
  backgroundAngle: 'background_angle',
  cardColor: 'card_color',
};

/** التحقق من رابط وسائط أو بصمة SHA-256 دون السماح ببروتوكولات خطرة أو حقن CSS. */
function validMediaRef(value: string): boolean {
  if (!value || value.length > 512) return false;
  if (/[\s"'()<>\\;\r\n]/.test(value)) return false;
  if (/^[0-9a-f]{32,64}$/i.test(value)) return true;
  if (/^\/v1\/media\/[0-9a-f]{32,64}$/i.test(value)) return true;
  if (/^https:\/\//i.test(value)) {
    try {
      const u = new URL(value);
      return u.protocol === 'https:' && !u.username && !u.password;
    } catch {
      return false;
    }
  }
  // معرّفات وسائط قصيرة مخزّنة محليًا أو مفاتيح رمزية نظيفة (مثل ava-1) دون أي بروتوكول خطر
  if (value.includes(':')) return false;
  return /^[a-zA-Z0-9._/-]{1,128}$/.test(value);
}

const MAX_SETTINGS_FIELDS = 64;
const MAX_SETTINGS_VALUE_BYTES = 32_768;

/** Theme values are data, never arbitrary CSS. Invalid fields leave the saved value intact. */
function validProfileField(key: string, value: unknown): boolean {
  if (['backgroundColor', 'backgroundGradient', 'cardColor'].includes(key)) {
    return value === null || (typeof value === 'string' && /^#[0-9a-fA-F]{6}$/.test(value));
  }
  if (key === 'backgroundAngle') {
    return value === null || (typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= 360);
  }
  if (key === 'accent') {
    return value === null || (typeof value === 'string' && (/^#[0-9a-fA-F]{6}$/.test(value) || /^[a-zA-Z0-9_-]{1,24}$/.test(value)));
  }
  if (key === 'displayName') {
    return value === null || (typeof value === 'string' && value.trim().length <= 40);
  }
  if (key === 'bio') {
    return value === null || (typeof value === 'string' && value.length <= 240);
  }
  if (key === 'avatarKey' || key === 'bannerKey') {
    return value === null || (typeof value === 'string' && (value === '' || validMediaRef(value)));
  }
  return false;
}

async function applyFieldMerge(
  op: IncomingOp,
  userId: string,
  now: number,
  env: Env,
): Promise<number> {
  const previous = await env.DB.prepare('SELECT rev FROM applied_ops WHERE op_id = ?')
    .bind(op.opId)
    .first<{ rev: number }>();
  if (previous) return Number(previous.rev);

  const patch = stripImmutable((op.payload['fields'] ?? {}) as Record<string, unknown>);
  const safeFields = Object.entries(patch)
    .filter(([key]) => /^[A-Za-z][A-Za-z0-9_]{0,63}$/.test(key))
    .slice(0, MAX_SETTINGS_FIELDS);

  try {
    return await commitAtNextRevision(env, now, [op.opId], (rev) => {
      const statements: D1PreparedStatement[] = [];

      if (op.kind === 'settings.patch') {
        statements.push(
          env.DB.prepare(
            `INSERT OR IGNORE INTO settings (user_id, data, field_revs, rev)
             VALUES (?, '{}', '{}', 0)`,
          ).bind(userId),
        );
        for (const [key, value] of safeFields) {
          const encoded = JSON.stringify(value);
          if (encoded === undefined || encoded.length > MAX_SETTINGS_VALUE_BYTES) continue;
          const path = `$.${key}`;
          statements.push(
            env.DB.prepare(
              `UPDATE settings
                  SET data = json_set(data, ?, json(?)),
                      field_revs = json_set(field_revs, ?, ?),
                      rev = ?
                WHERE user_id = ?
                  AND ? > COALESCE(json_extract(field_revs, ?), 0)
                  AND NOT EXISTS (SELECT 1 FROM applied_ops WHERE op_id = ?)`,
            ).bind(path, encoded, path, rev, rev, userId, rev, path, op.opId),
          );
        }
        // عند تعديل أي مفتاح خصوصية، نحدّث جدول السياسة المركزية وview_privacy في نفس المعاملة
        // لسحب البيانات الخاصة من أجهزة الأصدقاء عند مزامنتها دون حذف بيانات صاحب الحساب.
        const touchedPrivacy = safeFields.some(([key]) => PRIVACY_SETTING_KEYS.has(key));
        if (touchedPrivacy) {
          statements.push(env.DB.prepare(SQL_UPSERT_PRIVACY_STATE).bind(rev, userId));
          statements.push(env.DB.prepare(SQL_UPSERT_VIEW_PRIVACY_FROM_SETTINGS).bind(rev, userId));
        }
        const history = safeFields.find(([key, value]) => key === 'showRecentViews' && typeof value === 'boolean');
        if (history && history[1] === false) {
          statements.push(env.DB.prepare('DELETE FROM public_work_views WHERE user_id = ?').bind(userId));
        }
      } else {
        statements.push(
          env.DB.prepare(
            'INSERT OR IGNORE INTO profiles (user_id, field_revs, rev) VALUES (?, ?, 0)',
          ).bind(userId, '{}'),
        );
        for (const [key, value] of safeFields) {
          const column = PROFILE_COLUMNS[key];
          if (!column || !validProfileField(key, value)) continue;
          const path = `$.${key}`;
          statements.push(
            env.DB.prepare(
              `UPDATE profiles
                  SET ${column} = ?, field_revs = json_set(field_revs, ?, ?), rev = ?
                WHERE user_id = ?
                  AND ? > COALESCE(json_extract(field_revs, ?), 0)
                  AND NOT EXISTS (SELECT 1 FROM applied_ops WHERE op_id = ?)`,
            ).bind(value, path, rev, rev, userId, rev, path, op.opId),
          );
        }
      }

      statements.push(
        env.DB.prepare(
          'INSERT INTO applied_ops (op_id, user_id, kind, rev, applied_at) VALUES (?, ?, ?, ?, ?)',
        ).bind(op.opId, userId, op.kind, rev, now),
      );
      return statements;
    });
  } catch (error) {
    if (error instanceof DuplicateOpConflict) {
      const after = await env.DB.prepare('SELECT rev FROM applied_ops WHERE op_id = ?')
        .bind(op.opId)
        .first<{ rev: number }>();
      if (after) return Number(after.rev);
    }
    throw error;
  }
}

/** آخر المسار مفكوكًا، أو كما هو إن كان ترميزه مشوّهًا (فلا يُعرف صاحبه، بدل عطل 500). */
function pathPart(path: string, prefix: string): string {
  const raw = path.slice(prefix.length);
  try { return decodeURIComponent(raw); } catch { return raw; }
}

const MAX_OPS_PER_REQUEST = 200;

/**
 * تطبيق دفعة كتابة.
 *
 * كل عملية معرّفة بـop_id في applied_ops، فإعادة المحاولة بعد انقطاع الشبكة
 * لا تحتسب فصلًا مرتين ولا ترسل ترشيحًا مرتين.
 *
 * والأهم من الحجز نفسه أنه ذرّي مع الأثر: انظر التعليق قبل الدفعة أدناه.
 */
async function handleOps(request: Request, env: Env, userId: string, now: number): Promise<Response> {
  const body = (await request.json().catch(() => null)) as { ops?: unknown } | null;
  const raw = Array.isArray(body?.ops) ? body.ops : null;
  if (!raw) return json({ error: 'bad_request' }, { status: 400 });
  if (raw.length > MAX_OPS_PER_REQUEST) return json({ error: 'too_many_ops' }, { status: 413 });

  const ops = dedupeOps(
    raw
      .map((entry): IncomingOp | null => {
        const record = entry as Record<string, unknown> | null;
        const opId = asString(record?.['opId'], 80);
        const kind = asString(record?.['kind'], 40);
        if (!opId || !kind) return null;
        const payload = (record?.['payload'] ?? {}) as Record<string, unknown>;
        return { opId, kind, payload };
      })
      .filter((op): op is IncomingOp => op !== null),
  );
  if (ops.length === 0) return json({ applied: [], skipped: [], cursor: await currentRev(env) });

  const invalidRecommendations = await invalidRecommendationResponses(ops, userId, env);
  const acknowledged = await appliedOpIds(ops, env);
  const skipped = new Set<string>();
  const unapplied = new Set<string>(invalidRecommendations);

  // field merges تحتاج revision مستقلًا لأن field_revs نفسها تستخدمه للمقارنة.
  for (const op of ops) {
    if (!FIELD_MERGE_KINDS.has(op.kind) || unapplied.has(op.opId)) continue;
    if (acknowledged.has(op.opId)) continue;
    await applyFieldMerge(op, userId, now, env);
    acknowledged.add(op.opId);
  }

  let pending = ops.filter(
    (op) =>
      !FIELD_MERGE_KINDS.has(op.kind) &&
      !acknowledged.has(op.opId) &&
      !unapplied.has(op.opId),
  );

  // إدارة المجلس والأعمال من جهاز لم يثبت كلمة مرور المالك: بلا أثر، ويُقال للتطبيق أيها ينتظرها
  const ownerPassword = await ownerOpsAwaitingPassword(env, { userId, deviceId: request.headers.get(INTERNAL_DEVICE_HEADER) ?? '' }, pending);

  while (pending.length > 0) {
    const ctx = { ...(await loadOpContext(pending, env, userId, now)), ownerLimited: ownerPassword !== null };
    let builtForRevision: Array<{ op: IncomingOp; statements: D1PreparedStatement[] }> = [];

    // نبني أولًا على rev افتراضي داخل callback لاحقًا، لذلك نعيد البناء عند
    // كل محاولة commit. هذه الدالة فقط تحدد ما هو صالح وما هو noop قديم.
    const classify = (rev: number) => {
      builtForRevision = [];
      const effects: D1PreparedStatement[] = [];
      for (const op of pending) {
        if (DEPRECATED_NOOP_KINDS.has(op.kind)) {
          skipped.add(op.opId);
          continue;
        }
        const statements = statementsFor(op, userId, rev, now, env, ctx);
        if (!statements || statements.length === 0) {
          unapplied.add(op.opId);
          continue;
        }
        builtForRevision.push({ op, statements });
      }

      for (const item of builtForRevision) effects.push(...item.statements);
      for (const item of builtForRevision) {
        effects.push(
          env.DB.prepare(
            'INSERT INTO applied_ops (op_id, user_id, kind, rev, applied_at) VALUES (?, ?, ?, ?, ?)',
          ).bind(item.op.opId, userId, item.op.kind, rev, now),
        );
      }
      return effects;
    };

    // deprecated/invalid-only tail: no revision required.
    classify((await currentRev(env)) + 1);
    const commitCandidates = builtForRevision.map((item) => item.op);
    if (commitCandidates.length === 0) break;

    try {
      await commitAtNextRevision(
        env,
        now,
        commitCandidates.map((op) => op.opId),
        classify,
      );
      for (const op of commitCandidates) acknowledged.add(op.opId);
      break;
    } catch (error) {
      if (!(error instanceof DuplicateOpConflict)) throw error;

      // طلب موازٍ سبقنا بنفس op_id. نعترف بما ثبّته ونكمل بالبقية؛ لا نعيد
      // تنفيذ setter قديم فوق حالة أحدث.
      const raced = await appliedOpIds(commitCandidates, env);
      if (raced.size === 0) throw error;
      for (const opId of raced) acknowledged.add(opId);
      pending = pending.filter((op) => !raced.has(op.opId));
    }
  }

  const cursor = await currentRev(env);
  // رسائل لم تدخل محادثتها (مفتاحها أقدم من آخر عضو دخل، أو خرج صاحبها): العملية نفسها انتهت، والجهاز يقرر
  const unsettled = await unsettledMessages(ops, userId, env);
  return json({
    ...(unsettled.length ? { unsettledMessages: unsettled } : {}),
    applied: ops
      .filter((op) => acknowledged.has(op.opId) && !skipped.has(op.opId))
      .map((op) => op.opId),
    skipped: [...skipped],
    ...(ownerPassword?.length ? { ownerPassword } : {}),
    cursor,
    serverRev: cursor,
  });
}

// ───────────────────────────── الحضور ─────────────────────────────

/**
 * نبضة مطابقة للمخزون لا تُكتب قبل هذه المدة: كل نبضة كانت صفًا مكتوبًا، وهي أكثر ما يكتبه الخادم.
 * النبضة كل 25 ثانية، فتُكتب واحدة من كل اثنتين ويبقى عمر المخزون نحو 50 ثانية، تحت حد «خامل» (60 ث).
 */
const PRESENCE_REWRITE_MS = 40_000;

/**
 * نبضة حضور.
 *
 * لا ترفع rev: نبضة كل 25 ثانية × 3 مستخدمين تُبقي كل عميل يسحب فروقات إلى
 * الأبد. الحضور يُقرأ من مساره وحده، والحالة تُشتق من beat_at عند القراءة.
 */
async function handlePresenceBeat(
  request: Request,
  env: Env,
  userId: string,
  now: number,
): Promise<Response> {
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const status = asString(body?.['status'], 16) ?? 'ONLINE';
  await env.DB.prepare(
    `INSERT INTO presence
       (user_id, status, screen, series_ref, series_title, chapter_ref, chapter_label, chapter_number, beat_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT (user_id) DO UPDATE SET
       status = excluded.status, screen = excluded.screen,
       series_ref = excluded.series_ref, series_title = excluded.series_title,
       chapter_ref = excluded.chapter_ref, chapter_label = excluded.chapter_label,
       chapter_number = excluded.chapter_number, beat_at = excluded.beat_at
     WHERE presence.beat_at <= excluded.beat_at - ${PRESENCE_REWRITE_MS} OR presence.beat_at > excluded.beat_at
        OR presence.status IS NOT excluded.status OR presence.screen IS NOT excluded.screen
        OR presence.series_ref IS NOT excluded.series_ref OR presence.series_title IS NOT excluded.series_title
        OR presence.chapter_ref IS NOT excluded.chapter_ref OR presence.chapter_label IS NOT excluded.chapter_label
        OR presence.chapter_number IS NOT excluded.chapter_number`,
  )
    .bind(
      userId,
      status === 'READING' ? 'READING' : 'ONLINE',
      asString(body?.['screen'], 24),
      asString(body?.['seriesId'] ?? body?.['seriesRef'], 200),
      asString(body?.['seriesTitle'], 300),
      asString(body?.['chapterId'] ?? body?.['chapterRef'], 200),
      asString(body?.['chapterLabel'], 120),
      asNumber(body?.['chapterNumber']),
      now,
    )
    .run();
  // رقم المزامنة مع الرد: الجهاز يستغني به عن نبضة /v1/pulse مستقلة
  await publishDue(env, now);
  return json({ ok: true, rev: await currentRev(env) });
}

/**
 * الحضور كما يراه الآخرون.
 *
 * الإخفاء يُقرأ من `settings` في نفس المخزن الذي يملك الحضور. كان يعيش في
 * `vantara_user_gates` على مسار آخر: مخزن يملك الحضور ومخزن يملك خصوصيته يعني
 * أن إخفاءً مُفعَّلًا لا يُطبَّق على المسار الذي يستهلكه التطبيق فعلًا.
 */
async function handlePresenceList(env: Env, now: number): Promise<Response> {
  const { results } = await env.DB.prepare(
    `SELECT pr.user_id, a.username, p.display_name, p.avatar_key,
            pr.status, pr.screen, pr.series_ref, pr.series_title,
            pr.chapter_ref, pr.chapter_label, pr.chapter_number, pr.beat_at,
            s.data AS settings_data
       FROM presence pr
       JOIN accounts a USING (user_id)
       LEFT JOIN profiles p USING (user_id)
       LEFT JOIN settings s USING (user_id)
      WHERE a.lifecycle = 'ACTIVE' AND a.suspended_at IS NULL`,
  ).all<Record<string, unknown>>();

  return json({
    content: results.map((row) => {
      const beatAt = Number(row['beat_at'] ?? 0);
      const live = statusFor(now - beatAt, { reading: row['status'] === 'READING' });
      const policy = effectivePrivacy(row['settings_data'], now);
      const incognito = policy.incognito;
      // قاعدة الحجب من دالة المجال وحدها: حالة الاتصال و«يقرأ الآن 🔒 / يشاهد الآن 🔒» تبقى، وتفاصيل العمل تُحجب
      const visible = redactForViewers(
        {
          userId: String(row['user_id']),
          username: String(row['username']),
          status: live,
          ...(row['series_title'] !== null ? { seriesTitle: String(row['series_title']) } : {}),
          ...(row['chapter_label'] !== null ? { chapterLabel: String(row['chapter_label']) } : {}),
        },
        { incognito },
      );
      const workHidden = !policy.shareCurrent;
      const reading = visible.status === 'READING' && !incognito && !workHidden;
      return {
        userId: visible.userId,
        username: visible.username,
        displayName: row['display_name'] ?? row['username'],
        avatarKey: row['avatar_key'],
        status: visible.status,
        screen: incognito ? null : row['screen'],
        seriesRef: reading ? row['series_ref'] : null,
        seriesTitle: reading ? (visible.seriesTitle ?? null) : null,
        chapterLabel: reading ? (visible.chapterLabel ?? null) : null,
        chapterNumber: reading ? row['chapter_number'] : null,
        incognito,
        workHidden: visible.status === 'READING' && workHidden,
        lastSeenAt: beatAt || null,
      };
    }),
  });
}

// ───────────────────────── ملخص الأسبوع ─────────────────────────

/**
 * §32 — يُحسب عند الطلب لا بمهمة مجدولة.
 *
 * مهمةٌ مجدولة تفشل بصمت أسوأ من حسابٍ يُعاد، والمدى أسبوع لعشرة حسابات،
 * فالاستعلامات الأربعة أرخص من جدول يُصان.
 *
 * والقواعد كلها في `summariseWeek` بالمجال: هنا قراءة صفوف وتمرير لا منطق.
 *
 * **والإخفاء يُحترم كما في الحضور:** من كان مخفيًّا الآن يُعرض عدد فصوله
 * ويُحجب اسم عمله. قاعدة `redactForViewers` تقول إن الوجود يبقى وما يُقرأ
 * يُحجب، وملخصٌ يسمّي عملًا أخفاه صاحبه يكسرها من باب آخر.
 */
async function handleWeek(env: Env, viewerId: string, now: number): Promise<Response> {
  const window = weekEnding(now);
  const dayFrom = new Date(window.from - 86_400_000).toISOString().slice(0, 10);
  const dayTo = new Date(window.to + 86_400_000).toISOString().slice(0, 10);

  const [accounts, days, reads, ratings, settings] = await Promise.all([
    env.DB.prepare(
      `SELECT a.user_id, a.username, p.display_name
         FROM accounts a LEFT JOIN profiles p USING (user_id)
        WHERE a.lifecycle = 'ACTIVE' AND a.suspended_at IS NULL`,
    ).all<Record<string, unknown>>(),
    env.DB.prepare(
      `SELECT user_id, day, active_ms FROM usage_daily WHERE day >= ? AND day <= ?`,
    )
      .bind(dayFrom, dayTo)
      .all<Record<string, unknown>>(),
    env.DB.prepare(
      `SELECT user_id, series_ref, chapter_key, read_count, last_read_at
         FROM chapter_reads WHERE last_read_at >= ? AND last_read_at < ?`,
    )
      .bind(window.from, window.to)
      .all<Record<string, unknown>>(),
    env.DB.prepare(
      `SELECT user_id, series_ref, score, updated_at
         FROM ratings WHERE updated_at >= ? AND updated_at < ?`,
    )
      .bind(window.from, window.to)
      .all<Record<string, unknown>>(),
    env.DB.prepare(
      `SELECT s.user_id, s.data
         FROM accounts a JOIN settings s ON s.user_id = a.user_id
        WHERE a.lifecycle = 'ACTIVE'`,
    ).all<Record<string, unknown>>(),
  ]);

  const policies = new Map(settings.results.map((row) => [
    String(row['user_id']),
    effectivePrivacy(row['data'], now),
  ] as const));
  const shares = (id: string, kind: 'time' | 'progress' | 'activity') => {
    if (id === viewerId) return true;
    const p = policies.get(id);
    if (!p) return kind === 'activity';
    if (kind !== 'activity') return insightsFor(p, viewerId, id)[kind];
    return p.shareActivity;
  };
  const summary = summariseWeek(
    {
      accounts: accounts.results.map((row) => ({
        userId: String(row['user_id']),
        displayName: String(row['display_name'] ?? row['username'] ?? ''),
      })),
      days: days.results.filter((row) => shares(String(row['user_id']), 'time')).map((row) => ({
        userId: String(row['user_id']),
        day: String(row['day'] ?? ''),
        activeMs: Number(row['active_ms'] ?? 0),
      })),
      reads: reads.results.filter((row) => shares(String(row['user_id']), 'progress')).map((row) => ({
        userId: String(row['user_id']),
        seriesRef: String(row['series_ref'] ?? ''),
        chapterKey: String(row['chapter_key'] ?? ''),
        readCount: Number(row['read_count'] ?? 1),
        lastReadAt: Number(row['last_read_at'] ?? 0),
      })),
      ratings: ratings.results.filter((row) => shares(String(row['user_id']), 'activity')).map((row) => ({
        userId: String(row['user_id']),
        seriesRef: String(row['series_ref'] ?? ''),
        score: Number(row['score'] ?? 0),
        updatedAt: Number(row['updated_at'] ?? 0),
      })),
    },
    window,
  );

  const hidden = new Set(
    [...policies.entries()]
      .filter(([, p]) => p.incognito || p.privateAll || !p.shareCurrent)
      .map(([id]) => id),
  );

  return json({
    content: {
      ...summary,
      people: summary.people.map((person) =>
        hidden.has(person.userId) ? { ...person, topSeries: null, incognito: true } : person,
      ),
    },
  });
}

// ───────────────────────── المجموعات ─────────────────────────

/**
 * المفضلة أو أقرأ لاحقًا، مُثرية وجاهزة للعرض.
 *
 * سجل الفروقات يوصل الصفوف للعميل، وهذا المسار يعطي **نفس** القائمة محسوبة
 * على الخادم: مفيد للتحقق، ولجهاز بمرآة فارغة، ولئلا يكون ترتيب القائمة
 * مُعادًا في كل شاشة. القاعدة واحدة — `collectionView` من طبقة المجال.
 */
async function handleCollection(
  url: URL,
  env: Env,
  userId: string,
): Promise<Response> {
  const kind = url.searchParams.get('kind') ?? 'favorite';
  if (!isCollectionKind(kind)) return json({ error: 'unknown_kind' }, { status: 400 });
  const requested = url.searchParams.get('user');
  const owner = requested ?? userId;
  if (owner !== userId) {
    const raw = await env.DB.prepare('SELECT data FROM settings WHERE user_id = ?').bind(owner).first<{ data: string }>();
    const policy = effectivePrivacy(raw?.data);
    if (!canViewCollection(policy, kind)) return json({ error: 'forbidden' }, { status: 403 });
  }

  const [rows, works] = await env.DB.batch([
    env.DB.prepare(
      `SELECT kind, series_ref, member, position, updated_at
         FROM collections WHERE user_id = ? AND kind = ?`,
    ).bind(owner, kind),
    env.DB.prepare(
      `SELECT w.series_ref, w.title, w.cover_url, w.source_id, w.updated_at
         FROM works w
         JOIN collections c ON c.series_ref = w.series_ref
        WHERE c.user_id = ? AND c.kind = ?`,
    ).bind(owner, kind),
  ]);

  const items = collectionView({
    rows: (rows?.results ?? []) as unknown as CollectionRow[],
    works: (works?.results ?? []) as unknown as WorkDescriptor[],
    kind,
  });

  return json({
    kind,
    content: items,
    // النقص يُقال لا يُخمَّن: عمل بلا وصف تعرفه الشاشة فتطلبه بدل أن ترسم فراغًا
    needsDescriptor: items.filter((item) => item.needsDescriptor).map((item) => item.seriesRef),
  });
}

// ───────────────────── صندوق تقدم القراءة الصادر ─────────────────────

/**
 * ما لم يستلمه مالك التقدم بعد.
 *
 * بلا هذا المسار يبقى الصندوق مزخرفًا: صفوف تُكتب هنا ولا تُصرَّف أبدًا، فتقدم
 * كتابته فشلت عند المالك يضيع صامتًا بينما نسخته محفوظة عندنا. العميل يقرأه
 * عند الإقلاع، يدفع كل صف إلى المالك، ثم يرسل `progress.confirm`.
 *
 * السقف مقصود: التصريف عمل خلفية عند الإقلاع، لا مزامنة كاملة.
 */
async function handlePendingProgress(env: Env, userId: string): Promise<Response> {
  const { results } = await env.DB.prepare(
    `SELECT chapter_key, series_ref, page, ratio, updated_at
       FROM progress
      WHERE user_id = ? AND owner_synced = 0
      ORDER BY updated_at
      LIMIT 200`,
  )
    .bind(userId)
    .all<Record<string, unknown>>();

  return json({
    owner: ownerOf('reading.progress'),
    content: results.map((row) => ({
      chapterKey: row['chapter_key'],
      seriesRef: row['series_ref'],
      page: Number(row['page'] ?? 0),
      ratio: Number(row['ratio'] ?? 0),
      updatedAt: Number(row['updated_at'] ?? 0),
    })),
  });
}

// ───────────────────────────── الإحصائيات ─────────────────────────────

/** Projection عند الطلب: الجدول خاص، ولا يصل أي صف إلى مرآة جهاز آخر. */
async function handleInsights(env: Env, viewerId: string, targetId: string, workRef: string | null): Promise<Response> {
  const owner = viewerId === targetId;
  const account = await env.DB.prepare(
    'SELECT a.user_id, s.data FROM accounts a LEFT JOIN settings s ON s.user_id = a.user_id WHERE a.user_id = ?',
  ).bind(targetId).first<{ user_id: string; data: string | null }>();
  if (!account) return json({ error: 'not_found' }, { status: 404 });
  const policy = effectivePrivacy(account.data);
  const { time: timeShared, progress: progressShared } = insightsFor(policy, viewerId, targetId);
  // «عشان نعرف كم واحد في السيرفر كم شاف» (المالك، 31 ديسمبر 2026): مجموع ساعاته في دائرة الخادم للكل، بلا عمل ولا عنوان.
  // تفاصيله لمن اختاره، ومن أقفل مجموعه أيضًا (أو وضعه الخاص) لا يصل منه رقم واحد
  if (!timeShared && !progressShared) {
    const sections: Record<string, number> = { manga: 0, anime: 0, cinema: 0 };
    if (policy.insightTotal) {
      const rows = await env.DB.prepare('SELECT section, COALESCE(SUM(active_ms), 0) AS t FROM work_insights WHERE user_id = ? GROUP BY section')
        .bind(targetId).all<{ section: string; t: number }>();
      for (const r of rows.results ?? []) if (r.section in sections) sections[r.section] = Number(r.t ?? 0);
    }
    const totalMs = Object.values(sections).reduce((a, b) => a + b, 0);
    return json({ userId: targetId, locked: true, hidden: !policy.insightTotal, timeShared: false, progressShared: false, totalMs, sections, content: [] });
  }
  if (workRef && workRef.length > 200) return json({ error: 'invalid_work' }, { status: 400 });
  const [times, manga, anime] = await env.DB.batch<Record<string, unknown>>([
    timeShared
      ? env.DB.prepare(`SELECT series_ref, section, series_title, cover_url, active_ms FROM work_insights
                         WHERE user_id = ? ${workRef ? 'AND series_ref = ?' : ''} ORDER BY active_ms DESC`)
          .bind(targetId, ...(workRef ? [workRef] : []))
      : env.DB.prepare('SELECT series_ref FROM work_insights WHERE user_id = ? AND series_ref = ? AND 0').bind(targetId, workRef ?? ''),
    progressShared
      ? env.DB.prepare(`SELECT series_ref, COUNT(*) AS n FROM chapter_reads WHERE user_id = ? AND read_count > 0
                         ${workRef ? 'AND series_ref = ?' : ''} GROUP BY series_ref`)
          .bind(targetId, ...(workRef ? [workRef] : []))
      : env.DB.prepare('SELECT series_ref FROM chapter_reads WHERE user_id = ? AND 0').bind(targetId),
    progressShared
      ? env.DB.prepare(`SELECT series_ref, COUNT(*) AS n FROM chapter_marks WHERE user_id = ? AND read = 1
                         AND series_ref LIKE 'anime:%' ${workRef ? 'AND series_ref = ?' : ''} GROUP BY series_ref`)
          .bind(targetId, ...(workRef ? [workRef] : []))
      : env.DB.prepare('SELECT series_ref FROM chapter_marks WHERE user_id = ? AND 0').bind(targetId),
  ]);
  const items = new Map<string, { seriesRef: string; section: string; title: string | null; coverUrl: string | null; activeMs: number; completed: number }>();
  const ensure = (ref: string) => {
    if (!items.has(ref)) items.set(ref, { seriesRef: ref, section: ref.startsWith('anime:') ? 'anime' : ref.startsWith('cinema:') ? 'cinema' : 'manga', title: null, coverUrl: null, activeMs: 0, completed: 0 });
    return items.get(ref)!;
  };
  for (const r of times?.results ?? []) {
    const entry = ensure(String(r['series_ref']));
    entry.section = String(r['section']);
    entry.title = r['series_title'] == null ? null : String(r['series_title']);
    entry.coverUrl = r['cover_url'] == null ? null : String(r['cover_url']);
    entry.activeMs = Number(r['active_ms'] ?? 0);
  }
  for (const r of manga?.results ?? []) ensure(String(r['series_ref'])).completed = Number(r['n'] ?? 0);
  for (const r of anime?.results ?? []) ensure(String(r['series_ref'])).completed = Number(r['n'] ?? 0);
  // المخفي يغيب عن القائمة للجميع، ووقته يبقى في المجموع
  const totalMs = [...items.values()].reduce((sum, item) => sum + item.activeMs, 0);
  const hidden = await env.DB.prepare('SELECT series_ref FROM insight_hidden WHERE user_id = ?').bind(targetId).all<{ series_ref: string }>();
  const gone = new Set((hidden.results ?? []).map((r) => r.series_ref));
  const content = [...items.values()].filter((item) => !gone.has(item.seriesRef)).sort((a, b) => b.activeMs - a.activeMs);
  return json({ userId: targetId, timeShared, progressShared, totalMs, content });
}

async function handleInsightHide(request: Request, env: Env, userId: string, now: number): Promise<Response> {
  const body = await request.json().catch(() => null) as { seriesRef?: unknown } | null;
  const ref = typeof body?.seriesRef === 'string' ? body.seriesRef : '';
  if (!ref || ref.length > 200) return json({ error: 'invalid_work' }, { status: 400 });
  await env.DB.prepare('INSERT OR IGNORE INTO insight_hidden (user_id, series_ref, hidden_at) VALUES (?, ?, ?)').bind(userId, ref, now).run();
  return json({ ok: true });
}

async function handleStats(env: Env, viewerId: string, targetId: string, now: number): Promise<Response> {
  // الـendpoint القديم يعيد أرقام الوقت والتقدم معًا. لا نرسلها لصديق إلا
  // إذا سمح صاحبها بكليهما؛ المشاركة الجزئية تمرّ من projection الجديد.
  if (viewerId !== targetId) {
    const raw = await env.DB.prepare('SELECT data FROM settings WHERE user_id = ?').bind(targetId).first<{ data: string }>();
    const policy = effectivePrivacy(raw?.data);
    const seen = insightsFor(policy, viewerId, targetId);
    if (!seen.time || !seen.progress) {
      return json({ locked: true }, { status: 403 });
    }
  }
  const [reads, usage, followed, marks, sectionUsage] = await env.DB.batch<Record<string, unknown>>([
    env.DB.prepare(
      'SELECT chapter_key, read_count FROM chapter_reads WHERE user_id = ? AND read_count > 0',
    ).bind(targetId),
    env.DB.prepare('SELECT day, active_ms FROM usage_daily WHERE user_id = ?').bind(targetId),
    // المكتبة نفسها خاصة ولا تُزامَن للأصدقاء؛ عددها وحده إحصاء في الملف
    env.DB.prepare(
      "SELECT COUNT(*) AS n, COALESCE(SUM(CASE WHEN series_ref LIKE 'anime:%' THEN 1 ELSE 0 END), 0) AS anime, COALESCE(SUM(CASE WHEN series_ref LIKE 'cinema:%' THEN 1 ELSE 0 END), 0) AS cinema FROM library WHERE user_id = ? AND removed = 0",
    ).bind(targetId),
    env.DB.prepare('SELECT chapter_key, series_ref, read FROM chapter_marks WHERE user_id = ?').bind(targetId),
    env.DB.prepare('SELECT day, section, active_ms FROM usage_sections WHERE user_id = ?').bind(targetId),
  ]);
  // الأنمي يشارك عين الفصل بمفتاح `anime:<id>#ep:<n>`: حلقاته تُعدّ وحدها، لا فصولًا
  const isAnime = (row: Record<string, unknown>) => String(row['series_ref'] ?? '').startsWith('anime:');
  const animeMarks = (marks?.results ?? []).filter(isAnime);
  const watchedEpisodes = animeMarks.filter((row) => Number(row['read']) === 1).length;
  const watchedAnime = new Set(animeMarks.filter((row) => Number(row['read']) === 1).map((row) => String(row['series_ref']))).size;

  const stats = readStats(
    (reads?.results ?? []).map((row) => ({
      chapterKey: String(row['chapter_key']),
      readCount: Number(row['read_count'] ?? 0),
    })),
    (marks?.results ?? []).filter((row) => !isAnime(row)).map((row) => ({ chapterKey: String(row['chapter_key']), read: Number(row['read']) === 1 })),
  );

  const today = new Date(now).toISOString().slice(0, 10);
  const weekStart = new Date(now - 6 * 86_400_000).toISOString().slice(0, 10);
  let todayMs = 0;
  let weekMs = 0;
  let totalMs = 0;
  for (const row of usage?.results ?? []) {
    const day = String(row['day']);
    const ms = Number(row['active_ms'] ?? 0);
    totalMs += ms;
    if (day === today) todayMs += ms;
    if (day >= weekStart && day <= today) weekMs += ms;
  }

  // الوقت لكل قسم: اليوم، الأسبوع، الشهر، السنة، ومنذ البداية. «all» مجموعها
  const monthStart = today.slice(0, 7);
  const yearStart = today.slice(0, 4);
  const windowOf = (rows: Array<{ day: string; ms: number }>) => {
    const w = { todayMs: 0, weekMs: 0, monthMs: 0, yearMs: 0, totalMs: 0 };
    for (const { day, ms } of rows) {
      w.totalMs += ms;
      if (day === today) w.todayMs += ms;
      if (day >= weekStart && day <= today) w.weekMs += ms;
      if (day.startsWith(monthStart)) w.monthMs += ms;
      if (day.startsWith(yearStart)) w.yearMs += ms;
    }
    return w;
  };
  const mangaDays = (usage?.results ?? []).map((row) => ({ day: String(row['day']), ms: Number(row['active_ms'] ?? 0) }));
  const sectionDays = (name: string) =>
    (sectionUsage?.results ?? []).filter((row) => row['section'] === name).map((row) => ({ day: String(row['day']), ms: Number(row['active_ms'] ?? 0) }));
  const time = {
    manga: windowOf(mangaDays),
    anime: windowOf(sectionDays('anime')),
    cinema: windowOf(sectionDays('cinema')),
    all: windowOf([...mangaDays, ...sectionDays('anime'), ...sectionDays('cinema')]),
  };
  const followedAnime = Number(followed?.results?.[0]?.['anime'] ?? 0);
  const followedCinema = Number(followed?.results?.[0]?.['cinema'] ?? 0);
  // المانجا وحدها: الأنمي والسينما لهما عدّاداتهما
  const followedWorks = Number(followed?.results?.[0]?.['n'] ?? 0) - followedAnime - followedCinema;
  return json({ userId: targetId, ...stats, followedWorks, anime: { followed: followedAnime, watchedEpisodes, watchedAnime }, cinema: { followed: followedCinema }, usage: { todayMs, weekMs, totalMs }, time });
}

// ───────────────────────────── الصور ─────────────────────────────

function toBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
}
function fromBase64(text: string): Uint8Array {
  const binary = atob(text);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i);
  return out;
}

/**
 * رفع صورة ملف شخصي. يرجع رابطها الدائم.
 *
 * النوع من بايتات الملف لا من ترويسته، والحجم محدود للصورة وللحساب. والرابط
 * بعنوان المحتوى: الرفع المكرّر لنفس الصورة لا ينشئ صفًّا ثانيًا.
 */
async function readBoundedBytes(request: Request, maxBytes: number): Promise<Uint8Array<ArrayBuffer> | 'too_large'> {
  if (!request.body) {
    const buf = new Uint8Array(await request.arrayBuffer());
    return buf.length > maxBytes ? 'too_large' : buf;
  }
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value || value.byteLength === 0) continue;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel().catch(() => {});
        return 'too_large';
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return out;
}

async function handleMediaUpload(request: Request, env: Env, userId: string, url: URL, now: number): Promise<Response> {
  const declared = Number(request.headers.get('content-length') ?? '0');
  if (declared > MAX_MEDIA_BYTES) return json({ error: 'too_large', max: MAX_MEDIA_BYTES }, { status: 413 });
  const bytes = await readBoundedBytes(request, MAX_MEDIA_BYTES);
  if (bytes === 'too_large') return json({ error: 'too_large', max: MAX_MEDIA_BYTES }, { status: 413 });
  if (bytes.length === 0) return json({ error: 'empty' }, { status: 400 });
  // صورة، أو رسالة صوتية للمجلس — النوع من البايتات لا من الترويسة
  const mime = sniffImageType(bytes) ?? sniffAudioType(bytes);
  if (!mime) return json({ error: 'not_an_image' }, { status: 415 });

  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  const hash = [...digest].map((b) => b.toString(16).padStart(2, '0')).join('');
  // الحصة تُفحص داخل عبارة الإدراج نفسها: الفحص ثم الكتابة كانا يسمحان لرفعات متوازية بتجاوزها معًا
  const inserted = await env.DB.prepare(
    `INSERT INTO media (hash, owner_id, mime, size, data, created_at)
     SELECT ?, ?, ?, ?, ?, ?
      WHERE (SELECT COALESCE(SUM(size), 0) FROM media WHERE owner_id = ?) + ? <= ?
     ON CONFLICT (hash) DO NOTHING`,
  )
    .bind(hash, userId, mime, bytes.length, toBase64(bytes), now, userId, bytes.length, MAX_MEDIA_BYTES_PER_USER)
    .run();
  if (!inserted.meta?.changes) {
    // نفس الصورة محفوظة من قبل (رابطها لا يتغير) ليست تجاوزًا للحصة
    const exists = await env.DB.prepare('SELECT 1 AS ok FROM media WHERE hash = ?').bind(hash).first<{ ok: number }>();
    if (!exists) return json({ error: 'quota' }, { status: 413 });
  }
  await env.DB.prepare('INSERT OR IGNORE INTO media_owners (hash, user_id) VALUES (?, ?)').bind(hash, userId).run().catch(() => {});
  return json({ hash, mime, size: bytes.length, url: `${url.origin}/v1/media/${hash}` });
}

/**
 * الصورة نفسها، بلا جلسة: `<img>` لا يرسل ترويسة هوية، وشاشة «من يتابع؟»
 * تعرضها قبل الدخول. المعرّف بصمة محتوى لا تُخمَّن، والصورة لا تتغيّر أبدًا
 * تحت رابطها فتُخزَّن سنة. و`nosniff` مع سياسة محتوى فارغة: حتى لو التبس
 * نوعٌ على متصفح لا يُنفَّذ شيء.
 */
async function handleMediaGet(env: Env, hash: string): Promise<Response> {
  if (!isMediaHash(hash)) return new Response('not found', { status: 404 });
  const row = await env.DB.prepare('SELECT mime, data FROM media WHERE hash = ?')
    .bind(hash)
    .first<{ mime: string; data: string }>();
  if (!row) return new Response('not found', { status: 404 });
  return new Response(fromBase64(row.data).buffer as ArrayBuffer, {
    headers: {
      'content-type': row.mime,
      'cache-control': 'public, max-age=31536000, immutable',
      'x-content-type-options': 'nosniff',
      'content-security-policy': "default-src 'none'",
      // لون الخلفية الحريرية يُستخرج من الصورة في canvas: يحتاج CORS
      'access-control-allow-origin': '*',
      'cross-origin-resource-policy': 'cross-origin',
    },
  });
}

// ───────────────────────────── التوجيه ─────────────────────────────

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const cors = corsHeaders(request, env);
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });

    const url = new URL(request.url);
    const path = url.pathname.replace(/\/+$/, '') || '/';
    // ساعة الخادم هي المرجع الوحيد: ساعات الهواتف الثلاثة لا تتفق
    const now = Date.now();

    try {
      if (path === '/health' && url.searchParams.get('collectors') === '1') {
        // عام بلا جلسة: الحالة فقط (#323 U-17). نص last_error قد يحمل مضيفًا داخليًا أو رسالة مزوّد،
        // فلا يخرج؛ يبقى في الجدول لمن يشغّل الخادم.
        const rows = await env.DB.prepare('SELECT source, last_attempt_at, last_success_at, last_error IS NOT NULL AS failing FROM collector_state ORDER BY source')
          .all<{ source: string; last_attempt_at: number | null; last_success_at: number | null; failing: number }>();
        const collectors = (rows.results ?? []).map((r) => ({ source: r.source, last_attempt_at: r.last_attempt_at, last_success_at: r.last_success_at, failing: Boolean(r.failing) }));
        return json({ ok: true, collectors }, { status: 200 }, cors);
      }
      if (path === '/health') {
        // bundle: نسخة حزمة الخادم الشخصي (يضعها التطبيق عند الإنشاء والتحديث)؛ الخادم الأصلي ينشره CI بلا قيمة
        return json({ ok: true, protocol: SYNC_PROTOCOL, rev: await currentRev(env), bundle: env.VANTARA_BUNDLE_VERSION ?? null }, {}, cors);
      }

      if (path.startsWith('/v1/media/') && request.method === 'GET') {
        return await handleMediaGet(env, path.slice('/v1/media/'.length));
      }

      // بلا جلسة: ما تحتاجه شاشة اختيار الحساب فقط
      if (path === '/v1/accounts' && request.method === 'GET') {
        const response = await handleAccounts(env, now);
        return new Response(response.body, { status: response.status, headers: { ...JSON_HEADERS, ...cors } });
      }
      // فحص الجوال الدوري برمز الإشعارات وحده (لا جلسة): قراءة غير المعروض وتعليمه معروضًا فقط
      if (path === '/v1/notify/pending' || path === '/v1/notify/seen' || (path === '/v1/notify/device' && request.method === 'DELETE')) {
        const device = await notifyOwner(env, request, now);
        if (!device) return json({ error: 'unauthorized' }, { status: 401 }, cors);
        const response = path === '/v1/notify/pending' && request.method === 'GET'
          ? await pendingNotifications(env, device.userId, now)
          : path === '/v1/notify/seen' && request.method === 'POST'
            ? await markNotifySeen(env, device.userId, request, now)
            : path === '/v1/notify/device'
              ? await forgetNotifyDevice(env, device.hash)
              : json({ error: 'not_found' }, { status: 404 });
        return new Response(response.body, { status: response.status, headers: { ...JSON_HEADERS, ...cors } });
      }
      const token = bearerFrom(request);
      const userId = token ? await verifyToken(token, env.VANTARA_SESSION_SECRET) : null;
      if (!userId) return json({ error: 'unauthorized' }, { status: 401 }, cors);

      const conversation = await conversationRoute(path, url, request, env, userId, now, toBase64, fromBase64, readBoundedBytes);
      if (conversation) return new Response(conversation.body, { status: conversation.status, headers: { 'content-type': conversation.headers.get('content-type') ?? 'application/json', 'x-content-type-options': 'nosniff', 'cache-control': 'no-store', ...cors } });

      let response: Response | null = null;
      if (path === '/v1/privacy/capabilities' && request.method === 'GET') response = json({ recentViewsRevocable: true, unifiedPrivacy: true, insightViewers: true, privateAllSupported: true });
      else if (path === '/v1/notify/device' && request.method === 'POST') response = await registerNotifyDevice(env, userId, now, request.headers.get(INTERNAL_DEVICE_HEADER));
      else if (path.startsWith('/v1/source-latest') && (request.method === 'GET' || request.method === 'POST')) response = await handleSourceLatest(request, env, path, now);
      // Update Engine: الأجهزة مجسّات تبلّغ ما تراه، والخط الزمني ذاكرة VANTARA الثابتة
      // صحة المصادر من الأجهزة الحقيقية (عدّادات يومية بلا بيانات شخصية)
      else if (path === '/v1/diag/sources' && request.method === 'POST') response = await handleSourceReportPost(request, env, now);
      else if (path === '/v1/diag/sources' && request.method === 'GET') response = await handleSourceReportGet(url, env, now);
      else if (path === '/v1/updates/observe' && request.method === 'POST') response = await observeWithQuota(request, env, userId, now); // «جديد المفضلة» في الموجز على الجهاز (lib/digest.js)، لا إشعار من الخادم
      else if (path === '/v1/updates' && request.method === 'GET') response = await handleUpdatesList(url, env as UpdatesEnv);
      // نفس العمل بأسماء متقاربة في مصادر مختلفة (بدليل أعلى فصل): أسماء بديلة للفهرس
      else if (path === '/v1/updates/twins' && request.method === 'GET') response = await handleUpdatesTwins(env as UpdatesEnv, now);
      // آخر التحديثات المحلي: الخيطان الرفيعان (نسخة الحساب لصاحبه، وإشارات الأصحاب بلا هوية المرسل)
      else if (path === '/v1/latest/backup' && request.method === 'GET') response = await handleBackupGet(env, userId, url);
      else if (path === '/v1/latest/backup/events' && request.method === 'POST') response = await handleBackupEventsPost(request, env, userId, now);
      else if (path === '/v1/latest/backup' && request.method === 'POST') response = await handleBackupPut(request, env, userId, now);
      else if (path === '/v1/latest/signals' && request.method === 'POST') response = await handleSignalsPost(request, env, userId, now);
      else if (path === '/v1/latest/signals' && request.method === 'GET') response = await handleSignalsGet(url, env, userId, request);
      else if (path === '/v1/sync' && request.method === 'GET') response = await handleSync(url, env, userId, now);
      else if (path === '/v1/ops' && request.method === 'POST') response = await handleOps(request, env, userId, now);
      else if (path === '/v1/presence' && request.method === 'POST') response = await handlePresenceBeat(request, env, userId, now);
      else if (path === '/v1/presence' && request.method === 'GET') response = await handlePresenceList(env, now);
      else if (path === '/v1/collections' && request.method === 'GET') {
        response = await handleCollection(url, env, userId);
      }
      // تقييم السيرفر لعمل: متوسط تقييمات مستخدمي VANTARA من 5 (يبدأ 0). مجموع فقط: لا من قيّم ولا كم قيّم كل واحد
      else if (path === '/v1/ratings/avg' && request.method === 'GET') {
        const refs = (url.searchParams.get('refs') ?? '').split(',').map((x) => x.trim()).filter(Boolean).slice(0, 4);
        if (!refs.length) response = json({ score: 0, count: 0 });
        else {
          const row = await env.DB.prepare(`SELECT AVG(score) AS a, COUNT(*) AS n FROM ratings WHERE score > 0 AND series_ref IN (${refs.map(() => '?').join(',')})`).bind(...refs).first<{ a: number | null; n: number }>();
          response = json({ score: row?.a ? Math.round((row.a / 2) * 10) / 10 : 0, count: row?.n ?? 0 });
        }
      }
      else if (path === '/v1/week' && request.method === 'GET') response = await handleWeek(env, userId, now);
      // نبض خفيف: رقم آخر كتابة فقط. الجهاز يسأله كل ثوانٍ ويسحب حين يتقدّم —
      // رسالة صديقك تصلك في ثوانٍ لا بعد دقيقة، بلا سحب كامل كل مرة
      else if (path === '/v1/pulse' && request.method === 'GET') {
        await publishDue(env, now);
        response = json({ rev: await currentRev(env) });
      }
      else if (path === '/v1/progress/pending' && request.method === 'GET') {
        response = await handlePendingProgress(env, userId);
      }
      else if (path === '/v1/media' && request.method === 'POST') {
        response = await handleMediaUpload(request, env, userId, url, now);
      }
      // الترجمة لكل عضو فعّال ما لم يقصرها المالك على من يختار (الحصة وحدها تجيب، لتقول للجهاز «مقفلة»)
      else if (path.startsWith('/v1/translate/')) {
        // مفتاح المالك من لوحته، أو OPENAI_API_KEY القديم حتى يضعه. المعالجات لا ترى المفتاح: `access.fetch` يضيفه
        const access = await translationAccess(env, userId);
        const deps = { fetch: access.fetch, waitUntil: (p: Promise<unknown>) => ctx?.waitUntil?.(p) };
        const post = request.method === 'POST';
        // حصة الأسبوع لحاسبة المقدّمة، و«هل هي متاحة لي؟»: تجيب المقفل عليه أيضًا
        if (path === '/v1/translate/usage' && !post) response = await handleTranslateUsage(access.env, userId, now, access);
        else if (!access.allowed) response = json({ error: 'translation_locked' }, { status: 403 });
        // المحفوظ لأي حساب، وما لم يُترجم يمرّ بالنموذج
        else if (path === '/v1/translate/page' && post) response = await handleTranslatePage(request, access.env, userId, now, deps);
        // خط الرؤية: النصوص بمعرّفاتها من الجهاز، وLuna تردّ بالمعرّف
        else if (path === '/v1/translate/text-batch' && post) response = await handleTranslateTextBatch(request, access.env, userId, now, deps);
        else if (path === '/v1/translate/text' && post) response = await handleTranslateText(request, access.env, userId, now, deps);
        // التعلّم من الفصول العربية الموجودة لنفس العمل: القاموس والأسلوب مرة لكل عمل
        else if (path === '/v1/translate/learn' && post) response = await handleTranslateLearn(request, access.env, userId, now, deps);
        // مصغّرات طلبها البث ليعرف ألوان الشخصيات
        else if (path === '/v1/translate/look' && post) response = await handleTranslateLook(request, access.env, userId, now, deps);
        else if (path === '/v1/translate/cached' && !post) response = await handleTranslateCached(url, access.env);
        else if (path === '/v1/translate/glossary' && !post) response = await handleTranslateGlossary(url, access.env);
        // البث يخرج بترويسته هو، لا بترويسة JSON
        if (response?.headers.get('content-type')?.startsWith('application/x-ndjson')) {
          return new Response(response.body, { status: response.status, headers: { 'content-type': 'application/x-ndjson; charset=utf-8', 'cache-control': response.headers.get('cache-control') ?? 'no-cache', ...cors } });
        }
      }
      // قصص السينما بالعربية: محفوظة للجميع، والجديد يُترجم هنا بمفتاح الخادم
      else if (path === '/v1/cinema/overviews' && request.method === 'POST') response = await handleCinemaOverviews(request, env as CinemaEnv, userId, now);
      else if (path.startsWith('/v1/stats/') && request.method === 'GET') {
        response = await handleStats(env, userId, pathPart(path, '/v1/stats/'), now);
      }
      else if (path === '/v1/insights/hide' && request.method === 'POST') response = await handleInsightHide(request, env, userId, now);
      else if (path.startsWith('/v1/insights/') && request.method === 'GET') {
        response = await handleInsights(env, userId, pathPart(path, '/v1/insights/'), url.searchParams.get('work'));
      }

      if (!response) return json({ error: 'not_found' }, { status: 404 }, cors);
      return new Response(response.body, { status: response.status, headers: { ...JSON_HEADERS, ...cors } });
    } catch (error) {
      // B10: الرسالة لا تخرج — قد تحمل بنية الجدول أو جزءًا من قيمة —
      // لكن المعرّف يخرج. وهو الشيء الوحيد الذي يجعل «التطبيق ما اشتغل»
      // قابلًا للربط بهذا السطر بالذات.
      const correlationId = correlationIdFrom(request.headers.get(CORRELATION_HEADER));
      console.error('sync-worker', correlationId, error instanceof Error ? error.message : error);
      const unavailable = unavailableResponse(error, now, { ...cors, [CORRELATION_HEADER]: correlationId });
      if (unavailable) return unavailable;
      return json({ error: 'internal', correlationId }, { status: 500 }, {
        ...cors,
        [CORRELATION_HEADER]: correlationId,
      });
    }
  },
};
