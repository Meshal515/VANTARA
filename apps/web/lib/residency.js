/**
 * VANTARA — Server Residency, Capacity Limits, Quick Account Switcher & Local Accounts.
 *
 * القواعد الصارمة المعتمدة:
 * - حد أقصى 5 خوادم محفوظة على الجهاز (`MAX_SAVED_SERVERS = 5`).
 * - حد أقصى 5 حسابات سحابية محفوظة في قائمة «تبديل بين حساباتي» إجمالًا (`MAX_QUICK_SWITCH_ACCOUNTS = 5`).
 * - حد أقصى 10 حسابات محلية مستقلة (`MAX_LOCAL_ACCOUNTS = 10`) لا تُحتسب ضمن الحدود السحابية السابقة.
 * - حد أقصى 10 حسابات داخل كل خادم شاملًا المالك (`MAX_SERVER_ACCOUNTS = 10`).
 * - اسم المستخدم (`Username`) فريد داخل كل خادم بحروف إنجليزية صغيرة وأرقام و`_` و`.` بطول 3–20.
 * - لا يُخرج المستخدم من خادمه النشط بسبب إغلاق التطبيق أو تحديثه أو انقطاع الشبكة أو انتهاء التوكن.
 */

import { saveWithRelief } from './storage-relief.js';
import { getCachedLocalMediaUrl, isLocalMediaRef, preloadLocalMedia } from './local-media.js';
import { LEGACY_SERVER_ID, LEGACY_SERVER_URL } from './server-storage.js';
import { forgetServerCredentials, originOf } from './session-store.js';

export const MAX_SAVED_SERVERS = 5;
export const MAX_QUICK_SWITCH_ACCOUNTS = 5;
export const MAX_LOCAL_ACCOUNTS = 10;
export const MAX_SERVER_ACCOUNTS = 10;
export const DEFAULT_SERVER_ID = 'ngm-main';

export const RESIDENCY_KEY = 'vantara.residency.v1';
export const SERVERS_KEY = 'vantara.servers.v1';
export const QUICK_ACCOUNTS_KEY = 'vantara.quickAccounts.v1';
export const LOCAL_ACCOUNTS_KEY = 'vantara.localAccounts.v1';

export const RESIDENCY_MODES = {
  UNSET: 'UNSET',
  SERVER_ACCOUNT: 'SERVER_ACCOUNT',
  SERVER_GATE: 'SERVER_GATE',
  SERVERS_LIST: 'SERVERS_LIST',
  LOCAL_ACCOUNT: 'LOCAL_ACCOUNT',
  LOCAL_GATE: 'LOCAL_GATE',
  SAFE_EXIT: 'SAFE_EXIT',
};

const USERNAME_RE = /^[a-z0-9_.]{3,20}$/;

/** تطبيع اسم المستخدم الموحّد بين العميل والخادم: إنجليزي صغير فقط، 3–20 حرفًا. */
export function normalizeUsername(value) {
  if (typeof value !== 'string') return null;
  const cleaned = value.trim().toLowerCase();
  return USERNAME_RE.test(cleaned) ? cleaned : null;
}

export function isValidUsername(value) {
  return normalizeUsername(value) !== null;
}

function readJson(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

/** سجل الحسابات والخوادم: بلا مكان له لا يوجد حساب عند الفتح التالي. ما يُستعاد من الشبكة يُخلي له مكانًا، والنتيجة تُفحص. */
function writeJson(key, value) {
  return saveWithRelief(globalThis.localStorage, key, JSON.stringify(value));
}

function normalizeUrl(url) {
  return String(url ?? '').trim().replace(/\/+$/, '');
}

function makeServerId(url) {
  const clean = normalizeUrl(url).toLowerCase();
  let hash = 2166136261;
  for (let i = 0; i < clean.length; i += 1) {
    hash ^= clean.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return `srv-${(hash >>> 0).toString(36)}`;
}

// ───────────────────────── حالة الإقامة الدائمة ─────────────────────────

export function getResidency() {
  const saved = readJson(RESIDENCY_KEY, null);
  if (!saved || !Object.values(RESIDENCY_MODES).includes(saved.mode)) {
    return { mode: RESIDENCY_MODES.UNSET, serverId: null, accountId: null, updatedAt: 0 };
  }
  return {
    mode: saved.mode,
    serverId: typeof saved.serverId === 'string' ? saved.serverId : null,
    accountId: typeof saved.accountId === 'string' ? saved.accountId : null,
    reason: typeof saved.reason === 'string' ? saved.reason : null,
    updatedAt: Number(saved.updatedAt) || 0,
  };
}

export function setResidency(next) {
  const record = {
    mode: Object.values(RESIDENCY_MODES).includes(next?.mode) ? next.mode : RESIDENCY_MODES.UNSET,
    serverId: typeof next?.serverId === 'string' ? next.serverId : null,
    accountId: typeof next?.accountId === 'string' ? next.accountId : null,
    reason: typeof next?.reason === 'string' ? next.reason : null,
    updatedAt: Date.now(),
  };
  writeJson(RESIDENCY_KEY, record);
  return record;
}

// ───────────────────────── سجل الخوادم المحفوظة (حد أقصى 5) ─────────────────────────

export function listSavedServers() {
  const raw = readJson(SERVERS_KEY, []);
  return Array.isArray(raw) ? raw.filter((s) => s && typeof s.id === 'string' && typeof s.url === 'string') : [];
}

export function getSavedServer(serverId) {
  if (!serverId) return null;
  return listSavedServers().find((s) => s.id === serverId) ?? null;
}

// كل ما يخص خادمًا على الجهاز (اعتماده، معرّف الجهاز عنده، جلسته، بياناته) محفوظ بمعرّفه، والمعرّف يعلنه الخادم نفسه.
// فالمعرّف مربوط بأصل عنوانه (TLS) ويبقى مربوطًا بعد إزالة الخادم: خادم آخر يعلن المعرّف نفسه خادم آخر بمعرّف من عنوانه.
const serverOriginKey = (serverId) => `vantara.server.origin.v1:${serverId}`;

function boundOriginOf(serverId) {
  const saved = getSavedServer(serverId);
  if (saved) return originOf(saved.url);
  let bound = null;
  try { bound = localStorage.getItem(serverOriginKey(serverId)); } catch { /* بلا تخزين */ }
  return bound || (serverId === LEGACY_SERVER_ID ? originOf(LEGACY_SERVER_URL) : null);
}

function bindServerOrigin(serverId, url) {
  const origin = originOf(url);
  if (!origin) return;
  try { localStorage.setItem(serverOriginKey(serverId), origin); } catch { /* الخادم المحفوظ نفسه يحمل أصله */ }
}

/** المعرّف الذي سيحمله الخادم عند حفظه: المحفوظ بنفس العنوان أولًا، ثم المعلن إن لم يكن لخادم آخر، ثم المشتق من العنوان. */
export function serverIdForUrl(url, announcedId = null) {
  const clean = normalizeUrl(url);
  const known = listSavedServers().find((s) => normalizeUrl(s.url) === clean);
  if (known) return known.id;
  const announced = typeof announcedId === 'string' ? announcedId.trim() : '';
  if (!announced) return makeServerId(clean);
  const bound = boundOriginOf(announced);
  return bound && bound !== originOf(clean) ? makeServerId(clean) : announced;
}

export function saveServer(entry) {
  const url = normalizeUrl(entry?.url);
  if (!url) return { ok: false, error: 'invalid_url' };
  const servers = listSavedServers();
  const asked = typeof entry.id === 'string' ? entry.id.trim() : '';
  // المحفوظ بنفس العنوان هو نفسه. ومعرّف محفوظ لعنوان آخر لا يُستبدل عنوانه: خادم آخر بمعرّف من عنوانه
  const byUrl = servers.find((s) => normalizeUrl(s.url) === url);
  const id = byUrl?.id ?? (asked && !servers.some((s) => s.id === asked) ? asked : makeServerId(url));
  const existingIdx = servers.findIndex((s) => s.id === id);

  if (existingIdx === -1 && servers.length >= MAX_SAVED_SERVERS) {
    return { ok: false, error: 'server_limit_reached', limit: MAX_SAVED_SERVERS };
  }

  const prev = existingIdx >= 0 ? servers[existingIdx] : null;
  const merged = {
    id: prev?.id ?? id,
    url,
    name: String(entry.name ?? prev?.name ?? 'خادم VANTARA').trim().slice(0, 48) || 'خادم VANTARA',
    avatarKey: entry.avatarKey !== undefined ? entry.avatarKey : (prev?.avatarKey ?? null),
    membershipStatus: entry.membershipStatus ?? prev?.membershipStatus ?? 'ACTIVE', // ACTIVE | PENDING | ENDED
    infoRev: Number(entry.infoRev ?? prev?.infoRev ?? 0) || 0,
    memberCount: Number(entry.memberCount ?? prev?.memberCount ?? 0) || 0,
    membersPreview: Array.isArray(entry.membersPreview) ? entry.membersPreview : (prev?.membersPreview ?? []),
    lastSnapshotAt: Number(entry.lastSnapshotAt ?? prev?.lastSnapshotAt ?? 0) || 0,
    etag: entry.etag !== undefined ? entry.etag : (prev?.etag ?? null),
    memberToken: entry.memberToken !== undefined ? entry.memberToken : (prev?.memberToken ?? null),
    requestId: entry.requestId !== undefined ? entry.requestId : (prev?.requestId ?? null),
    requestSecret: entry.requestSecret !== undefined ? entry.requestSecret : (prev?.requestSecret ?? null),
    // الحساب الذي أنشأه قبول المالك لهذا الجهاز (أو ربطه به)؛ منه تُفتح الجلسة الأولى.
    userId: entry.userId !== undefined ? entry.userId : (prev?.userId ?? null),
    joinPolicy: entry.joinPolicy !== undefined ? entry.joinPolicy : (prev?.joinPolicy ?? null),
    migratedToUrl: entry.migratedToUrl !== undefined ? entry.migratedToUrl : (prev?.migratedToUrl ?? null),
    ...(prev?.owner ? { owner: prev.owner } : {}), // مالكه على بطاقته (screens/server-card.js)
    addedAt: prev?.addedAt ?? Date.now(),
  };

  const next = existingIdx >= 0
    ? servers.map((s, idx) => (idx === existingIdx ? merged : s))
    : [...servers, merged];
  if (!writeJson(SERVERS_KEY, next)) return { ok: false, error: 'storage_full' };
  bindServerOrigin(merged.id, url);
  return { ok: true, server: merged };
}

/** يحلّ مسار وسائط نسبي (`/v1/media/...`) أو مرجع IndexedDB محلي (`idb-media://...`) إلى رابط عرض فوري. */
export function resolveServerMediaUrl(src, serverUrl = null) {
  if (!src || typeof src !== 'string') return null;
  const trimmed = src.trim();
  if (!trimmed) return null;
  if (isLocalMediaRef(trimmed)) return getCachedLocalMediaUrl(trimmed) ?? trimmed;
  if (/^(https?:|data:|blob:)/i.test(trimmed)) return trimmed;
  if (trimmed.startsWith('/v1/media/') && serverUrl) {
    return `${String(serverUrl).replace(/\/+$/, '')}${trimmed}`;
  }
  // المجلس يحفظ الصورة بمعرّفها وحده (بصمة SHA-256): بلا هذا صارت المعرّف رابطًا نسبيًا فلم تظهر صورة الخادم
  if (/^[0-9a-f]{64}$/i.test(trimmed) && serverUrl) {
    return `${String(serverUrl).replace(/\/+$/, '')}/v1/media/${trimmed.toLowerCase()}`;
  }
  return trimmed;
}

/** يحمّل جميع صور وGIF الحسابات المحلية من IndexedDB للذاكرة قبل أول رسم. */
export async function hydrateLocalMediaAssets() {
  const locals = readJson(LOCAL_ACCOUNTS_KEY, []);
  const refs = Array.isArray(locals) ? locals.map((a) => a?.avatarKey).filter(Boolean) : [];
  await preloadLocalMedia(refs);
}

export function updateServerSnapshot(serverId, patch) {
  const servers = listSavedServers();
  const idx = servers.findIndex((s) => s.id === serverId);
  if (idx === -1) return null;
  const updated = {
    ...servers[idx],
    ...patch,
    lastSnapshotAt: patch.lastSnapshotAt ?? Date.now(),
  };
  servers[idx] = updated;
  writeJson(SERVERS_KEY, servers);
  return updated;
}

// ───────────────────────── قائمة «تبديل بين حساباتي» (حد أقصى 5 حسابات سحابية) ─────────────────────────

export function listQuickAccounts() {
  const raw = readJson(QUICK_ACCOUNTS_KEY, []);
  if (!Array.isArray(raw)) return [];
  const servers = new Map(listSavedServers().map((s) => [s.id, s]));
  return raw
    .filter((entry) => entry && typeof entry.serverId === 'string' && typeof entry.userId === 'string')
    .map((entry) => {
      const server = servers.get(entry.serverId) ?? null;
      const srvUrl = server?.url ?? entry.serverUrl ?? null;
      return {
        ...entry,
        avatarKey: resolveServerMediaUrl(entry.avatarKey, srvUrl),
        serverName: server?.name ?? entry.serverName ?? 'خادم VANTARA',
        serverAvatarKey: resolveServerMediaUrl(server?.avatarKey ?? entry.serverAvatarKey ?? null, srvUrl),
        serverUrl: srvUrl,
        membershipStatus: server?.membershipStatus ?? 'ACTIVE',
      };
    });
}

/** إضافة حساب سحابي إلى قائمة «تبديل بين حساباتي» ضمن سقف 5 حسابات إجمالًا. */
export function addQuickAccount(account) {
  if (!account?.serverId || !account?.userId) return { ok: false, error: 'bad_account' };
  const raw = readJson(QUICK_ACCOUNTS_KEY, []);
  const list = Array.isArray(raw) ? raw : [];
  const key = `${account.serverId}:${account.userId}`;
  const idx = list.findIndex((a) => `${a.serverId}:${a.userId}` === key);

  if (idx === -1 && list.length >= MAX_QUICK_SWITCH_ACCOUNTS) {
    return { ok: false, error: 'quick_account_limit_reached', limit: MAX_QUICK_SWITCH_ACCOUNTS };
  }

  const server = getSavedServer(account.serverId);
  const record = {
    key,
    serverId: account.serverId,
    userId: account.userId,
    username: account.username ?? '',
    displayName: account.displayName || account.username || 'حساب',
    avatarKey: account.avatarKey ?? null,
    serverName: server?.name ?? account.serverName ?? 'خادم VANTARA',
    serverAvatarKey: server?.avatarKey ?? account.serverAvatarKey ?? null,
    addedAt: idx >= 0 ? (list[idx].addedAt ?? Date.now()) : Date.now(),
  };

  const next = idx >= 0 ? list.map((a, i) => (i === idx ? record : a)) : [...list, record];
  writeJson(QUICK_ACCOUNTS_KEY, next);
  return { ok: true, account: record };
}

/**
 * إزالة حساب من قائمة «تبديل بين حساباتي» فقط — لا يحذف الحساب الحقيقي على الخادم
 * ولا يحذف بياناته المحلية أبدًا!
 */
export function removeQuickAccount(serverId, userId) {
  const raw = readJson(QUICK_ACCOUNTS_KEY, []);
  if (!Array.isArray(raw)) return { ok: true, removed: false };
  const key = `${serverId}:${userId}`;
  const next = raw.filter((a) => `${a.serverId}:${a.userId}` !== key);
  writeJson(QUICK_ACCOUNTS_KEY, next);
  return { ok: true, removed: next.length !== raw.length };
}

// ───────────────────────── الحسابات المحلية المستقلة (حد أقصى 10 — خارج حدود الـ5/5) ─────────────────────────

export function listLocalAccounts() {
  const raw = readJson(LOCAL_ACCOUNTS_KEY, []);
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((a) => a && typeof a.userId === 'string')
    .map((a) => ({
      ...a,
      avatarRef: a.avatarKey ?? null,
      avatarKey: resolveServerMediaUrl(a.avatarKey),
    }));
}

export function getLocalAccount(userId) {
  if (!userId) return null;
  return listLocalAccounts().find((a) => a.userId === userId) ?? null;
}

export function createLocalAccount({ displayName, avatarKey = null, color = null, pinDigits = null, pinHash = null } = {}) {
  const name = String(displayName ?? '').trim().replace(/\s+/g, ' ');
  if (!name || [...name].length > 32) return { ok: false, error: 'bad_name' };
  const list = storedLocalAccounts();
  if (list.length >= MAX_LOCAL_ACCOUNTS) {
    return { ok: false, error: 'local_account_limit_reached', limit: MAX_LOCAL_ACCOUNTS };
  }
  const userId = `local:${typeof crypto?.randomUUID === 'function' ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`}`;
  const account = {
    userId,
    displayName: name,
    avatarKey: typeof avatarKey === 'string' && avatarKey.length > 0 ? avatarKey : null,
    color: typeof color === 'string' ? color : null,
    pinDigits: Number.isInteger(pinDigits) ? pinDigits : null,
    pinHash: typeof pinHash === 'string' ? pinHash : null,
    createdAt: Date.now(),
  };
  // كان يُقال «تم» والحساب لا يوجد عند الفتح التالي، ومكتبته تبقى بلا مدخل إليها
  if (!writeJson(LOCAL_ACCOUNTS_KEY, [...list, account])) return { ok: false, error: 'storage_full' };
  return { ok: true, account };
}

/** القائمة كما خُزّنت: listLocalAccounts نسخة عرض (avatarKey رابط مؤقت محلول)، وكتابتها كانت تُضيع مرجع الصورة. */
function storedLocalAccounts() {
  const raw = readJson(LOCAL_ACCOUNTS_KEY, []);
  return Array.isArray(raw) ? raw.filter((a) => a && typeof a.userId === 'string') : [];
}

export function updateLocalAccount(userId, patch) {
  const list = storedLocalAccounts();
  const idx = list.findIndex((a) => a.userId === userId);
  if (idx === -1) return { ok: false, error: 'not_found' };
  const { avatarRef: _ref, ...clean } = patch ?? {};
  const updated = { ...list[idx], ...clean, userId };
  list[idx] = updated;
  writeJson(LOCAL_ACCOUNTS_KEY, list);
  return { ok: true, account: { ...updated, avatarRef: updated.avatarKey ?? null, avatarKey: resolveServerMediaUrl(updated.avatarKey) } };
}

export function deleteLocalAccount(userId) {
  const list = storedLocalAccounts();
  const next = list.filter((a) => a.userId !== userId);
  writeJson(LOCAL_ACCOUNTS_KEY, next);
  const res = getResidency();
  if (res.mode === RESIDENCY_MODES.LOCAL_ACCOUNT && res.accountId === userId) {
    setResidency({ mode: RESIDENCY_MODES.LOCAL_GATE, serverId: null, accountId: null });
  }
  return { ok: true, removed: next.length !== list.length };
}

// ───────────────────────── عمليات الخروج والحذف الخمس المفصولة ─────────────────────────

/** 1) الخروج من الحساب فقط: يرجع إلى «من يتابع؟» داخل الخادم نفسه ويبقي الخادم محفوظًا ونشطًا. */
export function exitAccount(serverId) {
  const activeServerId = serverId ?? getResidency().serverId;
  return setResidency({
    mode: activeServerId ? RESIDENCY_MODES.SERVER_GATE : RESIDENCY_MODES.UNSET,
    serverId: activeServerId ?? null,
    accountId: null,
  });
}

/** 2) الخروج من الخادم المتعمد: يرجع لشاشة الترحيب، ولا يدخل تلقائيًا في الفتح القادم، ويبقي الخادم واعتماده محفوظين. */
export function exitServer() {
  return setResidency({ mode: RESIDENCY_MODES.UNSET, serverId: null, accountId: null, reason: 'explicit_server_exit' });
}

/** 3) بعد حذف الحساب الشخصي: يزيل اختصاره من التبديل السريع ويبقي الخادم محفوظًا لدى المستخدم. */
export function handlePersonalAccountDeleted(serverId, userId) {
  if (serverId && userId) removeQuickAccount(serverId, userId);
  return setResidency({
    mode: serverId ? RESIDENCY_MODES.SERVER_GATE : RESIDENCY_MODES.UNSET,
    serverId: serverId ?? null,
    accountId: null,
    reason: 'account_deleted',
  });
}

/** 4) إزالة الخادم من الجهاز فقط: يحذفه من قائمة الجهاز واختصاراته ويوقف الاتصال به دون لمس الخادم الحقيقي على Cloudflare. */
export function removeServerFromDevice(serverId) {
  const removed = listSavedServers().find((s) => s.id === serverId) ?? null;
  if (removed) bindServerOrigin(serverId, removed.url); // خادم حُفظ قبل ربط المعرّف بأصله
  const servers = listSavedServers().filter((s) => s.id !== serverId);
  writeJson(SERVERS_KEY, servers);
  const rawQuick = readJson(QUICK_ACCOUNTS_KEY, []);
  if (Array.isArray(rawQuick)) {
    writeJson(QUICK_ACCOUNTS_KEY, rawQuick.filter((a) => a.serverId !== serverId));
  }
  // جلسته لا تبقى (لا يُفتح حساب من هذا الجهاز حتى يُعاد إضافته والدخول)، واعتماد الجهاز يبقى ليعود صاحبه بلا حبس
  void forgetServerCredentials(serverId, removed?.url ?? null);
  const current = getResidency();
  if (current.serverId === serverId) {
    setResidency({
      mode: servers.length > 0 ? RESIDENCY_MODES.SERVERS_LIST : RESIDENCY_MODES.UNSET,
      serverId: null,
      accountId: null,
    });
  }
  return { ok: true, remainingServers: servers.length };
}

/** 5) طرد العضو بواسطة المالك — VANTARA Safe Exit: يُعلّم الخادم «انتهت العضوية» ويبقي بياناته الشخصية محليًا. */
export function enterSafeExit(serverId, accountId) {
  if (serverId) {
    updateServerSnapshot(serverId, { membershipStatus: 'ENDED' });
  }
  return setResidency({
    mode: RESIDENCY_MODES.SAFE_EXIT,
    serverId: serverId ?? null,
    accountId: accountId ?? null,
    reason: 'membership_ended',
  });
}

// ───────────────────────── الترحيل الصامت للمستخدمين الحاليين (خادم Ngm) ─────────────────────────

/**
 * يرحّل المستخدمين الحاليين تلقائيًا إلى إقامة نشطة داخل خادمهم الحالي دون إظهار شاشة الترحيب.
 * يحافظ على التوافق الكامل مع مفاتيح الجلسة والمرآة القديمة لضمان Rollback بدون فقدان كتابات.
 */
export function migrateLegacyResidency({ defaultSyncUrl, session = null, legacyUser = null, majlisMeta = null } = {}) {
  const existing = getResidency();
  if (existing.mode !== RESIDENCY_MODES.UNSET || existing.reason === 'explicit_server_exit') {
    return { migrated: false, residency: existing };
  }

  const activeUser = session?.user ?? legacyUser ?? null;
  if (!activeUser?.userId || !defaultSyncUrl) {
    return { migrated: false, residency: existing };
  }

  const serverName = majlisMeta?.name || 'العيال';
  const serverAvatar = majlisMeta?.avatar_key ?? null;
  saveServer({
    id: DEFAULT_SERVER_ID,
    url: defaultSyncUrl,
    name: serverName,
    avatarKey: serverAvatar,
    membershipStatus: 'ACTIVE',
  });

  addQuickAccount({
    serverId: DEFAULT_SERVER_ID,
    userId: activeUser.userId,
    username: activeUser.username ?? '',
    displayName: activeUser.displayName ?? activeUser.username ?? '',
    avatarKey: activeUser.avatarKey ?? null,
    serverName,
    serverAvatarKey: serverAvatar,
  });

  const residency = setResidency({
    mode: RESIDENCY_MODES.SERVER_ACCOUNT,
    serverId: DEFAULT_SERVER_ID,
    accountId: activeUser.userId,
  });
  return { migrated: true, residency };
}
