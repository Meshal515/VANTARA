/**
 * مصفوفة الصلاحيات: كل مسار `/v1/*` في كود الخادم يُستخرج من المصدر نفسه، فلا يفلت مسار جديد.
 *
 * - مسار محمي: بلا جلسة، وبجلسة جهاز أُلغي، وبجلسة حساب موقوف، لا يرد بنجاح (2xx) ولا بانهيار (5xx).
 * - مسار عام: مذكور هنا باسمه وسببه (له برهانه الخاص أو بياناته عامة)، ولا ينهار لطلب ناقص أو عابث.
 *
 * مسار جديد لا يصنّفه كاتبه يُختبر كمحمي تلقائيًا: إن كان يرد بلا جلسة يفشل هذا الاختبار حتى يُذكر هنا بسببه.
 * مستوى الصرامة (قرار المالك، 4 ديسمبر 2026): فوق المتوسط. الرفض المقبول أي 4xx بسبب واضح، لا رمز بعينه.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import worker, { hashDeviceSecret } from './secure-index.ts';
import { createAccount } from './accounts.ts';
import { SQL_UPSERT_PRIVACY_STATE } from './privacy-policy.ts';
import { sqliteEnv } from './test-d1.ts';

const PEPPER = 'device-pepper-for-tests-only-32-chars-x';
const BOOTSTRAP = 'bootstrap-secret-for-tests-only-32-chars';
const ctx = { waitUntil: () => {} };

/** عام بسبب: له برهانه الخاص (جهاز، سر طلب، سر تأسيس، رمز عضوية) أو بياناته عامة بطبيعتها. */
const PUBLIC: Record<string, string> = {
  '/health': 'فحص الحياة',
  '/v1/version': 'أقل نسخة مدعومة (عامة)',
  '/v1/session': 'إصدار الجلسة ببرهان الجهاز',
  '/v1/server/bootstrap': 'سر التأسيس',
  '/v1/server/recover-owner': 'سر يضعه صاحب حساب Cloudflare',
  '/v1/server/owner-return': 'كلمة مرور المالك أو PIN، بعشر محاولات بالإجمال',
  '/v1/server/prejoin': 'معاينة الخادم قبل الانضمام',
  '/v1/server/snapshot': 'لقطة الخادم لأعضائه ومعاينته (اسم وصورة)',
  '/v1/membership/request': 'طلب انضمام ببرهان الجهاز',
  '/v1/membership/cancel': 'سر الطلب',
  '/v1/membership/status': 'سر الطلب',
  '/v1/membership/accounts': 'رمز العضوية',
  '/v1/membership/account': 'رمز العضوية',
  '/v1/trust/recover': 'رمز استعادة من الأمين',
  '/v1/device/rotate': 'الاعتماد القديم للجهاز',
  '/v1/security/events': 'برهان جهاز موثوق («لست أنا»)',
  '/v1/security/undo': 'برهان جهاز موثوق («لست أنا»)',
  '/v1/security/confirm': 'برهان جهاز موثوق أقدم («هذا أنا»)',
  '/v1/accounts': 'قائمة «من يتابع؟» (لأعضاء الخادم المؤسَّس فقط)',
  '/v1/media/': 'صورة بمعرّف محتواها (لا يُخمَّن)',
  '/v1/notify/pending': 'رمز إشعارات الجهاز',
  '/v1/notify/seen': 'رمز إشعارات الجهاز',
  '/v1/notify/device': 'رمز إشعارات الجهاز',
};

/** يقبل رمزًا ساريًا ولو أُلغي جهازه، لأنه يُنقص الصلاحية ولا يزيدها: الجهاز يخرج نفسه فقط. */
const SELF_REDUCING: Record<string, string> = {
  '/v1/device/logout': 'الجهاز يُلغي نفسه',
};

/** كل مسار وطريقته كما في الكود (مقارنة path === '…' وطريقة الطلب إن ذُكرت في السطر نفسه). */
function routesFromSource(): Array<{ path: string; method: string }> {
  const dir = import.meta.dirname;
  const out = new Map<string, { path: string; method: string }>();
  for (const file of readdirSync(dir).filter((f) => f.endsWith('.ts') && !f.includes('.test.') && f !== 'test-d1.ts')) {
    for (const line of readFileSync(join(dir, file), 'utf8').split('\n')) {
      for (const m of line.matchAll(/path(?: === |\.startsWith\()'(\/(?:v1\/[^']+|health))'(?:[^\n]*?request\.method === '([A-Z]+)')?/g)) {
        const methods = m[2] ? [m[2]] : ['GET', 'POST'];
        for (const method of methods) out.set(`${method} ${m[1]}`, { path: m[1]!, method });
      }
    }
  }
  return [...out.values()].sort((a, b) => `${a.path}${a.method}`.localeCompare(`${b.path}${b.method}`));
}

const isPublic = (path: string) => Object.keys(PUBLIC).some((p) => (p.endsWith('/') ? path.startsWith(p) : path === p));

async function call(env: unknown, method: string, path: string, token?: string) {
  const res = await worker.fetch(new Request(`https://sync.test${path}`, {
    method,
    headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: method === 'GET' ? null : JSON.stringify({ userId: 'not-a-user', deviceId: 'not-a-device-0000', deviceCredential: 'x'.repeat(40) }),
  }), env as never, ctx);
  return res.status;
}

async function world() {
  const { env, db } = sqliteEnv({
    VANTARA_SESSION_SECRET: 'session-secret-that-is-at-least-32-characters',
    VANTARA_IDENTITY_SECRET: 'identity-secret-for-tests-only-32-chars',
    VANTARA_DEVICE_PEPPER: PEPPER,
    VANTARA_BOOTSTRAP_SECRET: BOOTSTRAP,
  });
  const boot = await worker.fetch(new Request('https://sync.test/v1/server/bootstrap', {
    method: 'POST', headers: { 'content-type': 'application/json', 'x-vantara-bootstrap-secret': BOOTSTRAP },
    body: JSON.stringify({ serverId: 'srv-authz', serverName: 'خادم', username: 'owner_authz', displayName: 'المالك', deviceId: 'owner-device-000001', deviceCredential: 'owner-credential-at-least-32-chars-01' }),
  }), env, ctx);
  if (!boot.ok) throw new Error(`bootstrap failed ${boot.status}`);
  /** حساب عضو بجهاز موثوق وجلسة سارية، ثم يُفسد كما يُطلب (جهاز ملغى، حساب موقوف). */
  const member = async (name: string) => {
    const created = await createAccount(env, Date.now(), { username: name, displayName: name });
    if (!created.ok) throw new Error('account');
    const userId = created.account.userId;
    const deviceId = `${name}-device-0001`;
    const credential = `${name}-credential-at-least-32-chars-000`;
    db.prepare('INSERT INTO trusted_devices (device_id, user_id, credential_hash, created_at, last_used_at, revoked_at) VALUES (?, ?, ?, ?, ?, NULL)')
      .run(deviceId, userId, await hashDeviceSecret(credential, PEPPER), Date.now(), Date.now());
    const session = await worker.fetch(new Request('https://sync.test/v1/session', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ userId, deviceId, deviceCredential: credential }),
    }), env, ctx);
    const token = (await session.json() as { token?: string }).token;
    if (!token) throw new Error(`session ${session.status}`);
    return { userId, deviceId, token };
  };
  const revoked = await member('revoked_member');
  db.prepare('UPDATE trusted_devices SET revoked_at = ? WHERE device_id = ?').run(Date.now(), revoked.deviceId);
  const suspended = await member('suspended_member');
  db.prepare('UPDATE accounts SET suspended_at = ? WHERE user_id = ?').run(Date.now(), suspended.userId);
  return { env, revokedToken: revoked.token, suspendedToken: suspended.token };
}

const ok = (status: number) => status >= 200 && status < 300;

describe('مصفوفة الصلاحيات: كل مسار في الخادم', () => {
  const routes = routesFromSource();

  it('يجد مسارات الخادم كلها من الكود (لا قائمة يدوية تنسى جديدًا)', () => {
    expect(routes.length).toBeGreaterThan(80);
  });

  it('كل مسار محمي يرفض بلا جلسة، وبجهاز ملغى، وبحساب موقوف، ولا ينهار', async () => {
    const { env, revokedToken, suspendedToken } = await world();
    const leaks: string[] = [];
    for (const { path, method } of routes.filter((r) => !isPublic(r.path))) {
      for (const [who, token] of [['بلا جلسة', undefined], ['جهاز ملغى', revokedToken], ['حساب موقوف', suspendedToken]] as const) {
        if (token && SELF_REDUCING[path]) continue;
        const status = await call(env, method, path, token);
        if (ok(status) || status >= 500) leaks.push(`${method} ${path} (${who}) → ${status}`);
      }
    }
    expect(leaks).toEqual([]);
  });

  it('كل مسار عام لا ينهار لطلب ناقص أو عابث، ولا يُعلن عامًا ما ليس في الكود', async () => {
    const { env } = await world();
    const crashes: string[] = [];
    for (const { path, method } of routes.filter((r) => isPublic(r.path))) {
      const status = await call(env, method, path);
      if (status >= 500) crashes.push(`${method} ${path} → ${status}`);
    }
    expect(crashes).toEqual([]);
    const stale = Object.keys(PUBLIC).filter((p) => !routes.some((r) => (p.endsWith('/') ? r.path.startsWith(p) : r.path === p)));
    expect(stale).toEqual([]);
  });
});

// ───────────────────────── المصفوفة الكاملة: كل مسار × كل دور ─────────────────────────
/**
 * - public: بلا جلسة، له برهانه الخاص أو بياناته عامة.
 * - self:   بجلسة، يقرأ ويكتب حساب صاحب الجلسة وحده، وما يشاركه الأعضاء بإذن صاحبه.
 * - secret: مثل self، ولحساب المالك من جهاز أثبت كلمة مروره إن وُضعت (أسرار الحساب وأجهزته).
 * - owner:  مالك الخادم، من جهاز أثبت كلمة مروره إن وُضعت.
 * - gone:   مسار متقاعد: لا يعطي شيئًا لأحد (410 أو 404).
 * - prefix: بادئة في الموجّه؛ مساراتها مذكورة بأسمائها.
 * مسار جديد في الكود غير مذكور هنا يُفشل الاختبار حتى يُصنَّف.
 */
type Kind = 'public' | 'self' | 'secret' | 'owner' | 'gone' | 'prefix';
const CLASS: Record<Kind, string[]> = {
  public: Object.keys(PUBLIC),
  self: [
    '/v1/accounts/delete/commit', '/v1/accounts/restore', '/v1/cinema/overviews', '/v1/collections', '/v1/conversations/media', '/v1/conversations/media/',
    '/v1/conversations/vault', '/v1/conversations/vault/pair', '/v1/conversations/vault/pair/open', '/v1/conversations/vault/pin', '/v1/conversations/vault/pin/open', '/v1/device/logout', '/v1/devices',
    '/v1/diag/sources', '/v1/insights/', '/v1/insights/hide', '/v1/latest/backup', '/v1/latest/backup/events', '/v1/latest/collector-policy',
    '/v1/latest/signals', '/v1/media', '/v1/ops', '/v1/presence', '/v1/privacy/capabilities', '/v1/progress/pending', '/v1/pulse',
    '/v1/ratings/avg', '/v1/server/adopt', '/v1/source-latest', '/v1/source-latest/claim', '/v1/stats/',
    '/v1/sync', '/v1/together/rooms', '/v1/translate/cached', '/v1/translate/glossary', '/v1/translate/learn', '/v1/translate/look', '/v1/translate/page',
    '/v1/translate/text', '/v1/translate/text-batch', '/v1/translate/usage', '/v1/trust', '/v1/trust/remove', '/v1/updates', '/v1/updates/observe',
    '/v1/updates/twins', '/v1/week',
  ],
  secret: ['/v1/account/password', '/v1/pin', '/v1/accounts/delete', '/v1/accounts/archive', '/v1/device/logout-all', '/v1/devices/revoke', '/v1/trust/add', '/v1/trust/issue-code'],
  owner: [
    '/v1/accounts/create', '/v1/admin/accounts', '/v1/admin/collector-policy', '/v1/admin/delete', '/v1/admin/end-membership', '/v1/admin/translation-key',
    '/v1/admin/pin-key', '/v1/admin/prove-owner', '/v1/admin/signout', '/v1/admin/suspend', '/v1/admin/undelete', '/v1/membership/decide',
    '/v1/membership/pending', '/v1/server/invites', '/v1/server/invites/revoke', '/v1/server/meta',
  ],
  gone: ['/v1/device/approve', '/v1/device/claim', '/v1/device/pair', '/v1/device/pending', '/v1/device/recover', '/v1/device/request'],
  prefix: ['/v1/admin/', '/v1/device/', '/v1/together/', '/v1/translate/'],
};
const METHODS = ['GET', 'POST', 'PATCH', 'DELETE'] as const;
/** ما يثبت به الجهاز كلمة مرور المالك: يُسمح به قبل إثباتها، ويطلبها. ووضع كلمة المرور يطلب الحالية بنفسه. */
const PROVES_ITSELF = '/v1/admin/prove-owner';
const ASKS_ITSELF = '/v1/account/password';
const SECRET_TEXT = 'علامة-خاصة-بالعضو-الآخر';
const MATRIX_MEDIA = '00000000-0000-4000-8000-00000000abcd';

/** كل نص مسار في كود الخادم، بأي صيغة كُتب (مقارنة، قائمة، ثابت)، لا المقارنات المباشرة وحدها. */
function pathsInSource(): string[] {
  const dir = import.meta.dirname;
  const out = new Set<string>();
  for (const file of readdirSync(dir).filter((f) => f.endsWith('.ts') && !f.includes('.test.') && f !== 'test-d1.ts')) {
    for (const m of readFileSync(join(dir, file), 'utf8').matchAll(/['"](\/(?:v1\/[^'"\s?]*|health))['"?]/g)) out.add(m[1]!);
  }
  return [...out].sort();
}

async function matrixWorld() {
  const { env, db } = sqliteEnv({
    VANTARA_SESSION_SECRET: 'session-secret-that-is-at-least-32-characters',
    VANTARA_IDENTITY_SECRET: 'identity-secret-for-tests-only-32-chars',
    VANTARA_DEVICE_PEPPER: PEPPER,
    VANTARA_BOOTSTRAP_SECRET: BOOTSTRAP,
    ENFORCE_VERSION_GATE: '1',
    MIN_STABLE_ANDROID_VERSION: '0.0.233',
  });
  const send = async (method: string, path: string, token: string | null, body: unknown, headers: Record<string, string> = { 'x-vantara-version': '0.0.259', 'x-vantara-platform': 'android', 'x-vantara-channel': 'stable' }) => {
    const res = await worker.fetch(new Request(`https://sync.test${path}`, {
      method, body: method === 'GET' ? null : JSON.stringify(body),
      headers: { 'content-type': 'application/json', ...headers, ...(token ? { authorization: `Bearer ${token}` } : {}) },
    }), env as never, ctx);
    return { status: res.status, text: await res.text() };
  };
  const boot = JSON.parse((await send('POST', '/v1/server/bootstrap', null, { serverId: 'srv-matrix', serverName: 'خادم', username: 'owner_mx', displayName: 'المالك', deviceId: 'owner-device-000001', deviceCredential: 'owner-credential-at-least-32-chars-01' }, { 'x-vantara-bootstrap-secret': BOOTSTRAP, 'x-vantara-version': '0.0.259' })).text) as { token: string; user: { userId: string } };
  const ownerId = boot.user.userId;
  const person = async (name: string) => {
    const created = await createAccount(env, Date.now(), { username: name, displayName: name });
    if (!created.ok) throw new Error('account');
    return created.account.userId;
  };
  const device = async (deviceId: string, userId: string) => {
    const credential = `${deviceId}-credential-at-least-32-chars`;
    db.prepare('INSERT INTO trusted_devices (device_id, user_id, credential_hash, created_at, last_used_at, revoked_at) VALUES (?, ?, ?, 1, 1, NULL)')
      .run(deviceId, userId, await hashDeviceSecret(credential, PEPPER));
    return (JSON.parse((await send('POST', '/v1/session', null, { userId, deviceId, deviceCredential: credential })).text) as { token: string }).token;
  };
  const memberId = await person('member_mx');
  const otherId = await person('other_mx');
  const tokens = {
    member: await device('member-device-0001', memberId),
    revoked: await device('revoked-device-0001', memberId),
    ownerLimited: await device('owner-second-00001', ownerId),
    ownerAdmin: boot.token,
  };
  await device('other-device-00001', otherId);
  // بيانات خاصة للعضو الآخر في كل جدول يصله مسار، بعلامة لا تظهر لغيره أبدًا
  db.prepare("UPDATE settings SET data = json_object('privateAll', json('true'), 'note', ?) WHERE user_id = ?").run(SECRET_TEXT, otherId);
  const seed = (sql: string, ...values: unknown[]) => db.prepare(sql).run(...(values as never[]));
  seed(SQL_UPSERT_PRIVACY_STATE, 1, otherId); // كما يكتبها settings.patch: وضع الخصوصية الشامل
  seed("INSERT INTO works (series_ref, title, updated_at, rev) VALUES ('manga:secret', ?, 1, 1)", 'عمل');
  seed("INSERT INTO library (user_id, series_ref, series_title, added_at, removed, rev) VALUES (?, 'manga:secret', ?, 1, 0, 1)", otherId, SECRET_TEXT);
  seed("INSERT INTO progress (user_id, chapter_key, series_ref, page, updated_at, rev, owner_synced) VALUES (?, ?, 'manga:secret', 1, 1, 1, 0)", otherId, SECRET_TEXT);
  seed('INSERT INTO rafiq_conversations (id, user_id, summary, created_at, updated_at) VALUES (?, ?, ?, 1, 1)', 'conv-1', otherId, SECRET_TEXT);
  seed("INSERT INTO rafiq_messages (id, conversation_id, user_id, role, content, created_at) VALUES ('msg-1', 'conv-1', ?, 'user', ?, 1)", otherId, SECRET_TEXT);
  seed('INSERT INTO notifications (id, user_id, kind, body, created_at, rev) VALUES (?, ?, ?, ?, ?, 1)', 'note-1', otherId, 'MESSAGE', SECRET_TEXT, Date.now());
  // محادثة خاصة بين العضو الآخر وثالث، وخزنة مفتاحه: لا يراهما عضو ولا مالك من أي مسار
  const third = await person('third_mx');
  seed("INSERT INTO conversations (id, kind, created_at, members_rev, rev) VALUES ('dm:mx', 'direct', 1, 1, 1)");
  for (const who of [otherId, third]) seed("INSERT INTO conversation_members (conv_id, user_id, joined_at, since_rev, rev) VALUES ('dm:mx', ?, 1, 1, 1)", who);
  seed("INSERT INTO conversation_messages (id, conv_id, sender_id, kind, box, media_id, created_at, born_rev, rev) VALUES ('mx-private-message', 'dm:mx', ?, 'sealed', ?, ?, 1, 1, 1)", otherId, SECRET_TEXT, MATRIX_MEDIA);
  seed("INSERT INTO conversation_media (id, conv_id, owner_id, size, data, created_at) VALUES (?, 'dm:mx', ?, 3, ?, 1)", MATRIX_MEDIA, otherId, btoa('mx-private-file'));
  seed("INSERT INTO conversation_keys (conv_id, key_id, by_user, sealed, born_rev, rev) VALUES ('dm:mx', 'k', ?, ?, 1, 1)", otherId, SECRET_TEXT);
  for (const kind of ['pin', 'pair']) seed('INSERT INTO message_vaults (user_id, kind, salt, rounds, vault, proof, created_at) VALUES (?, ?, ?, 600000, ?, ?, 1)', otherId, kind, SECRET_TEXT, SECRET_TEXT, SECRET_TEXT);
  const heal = db.prepare("UPDATE trusted_devices SET revoked_at = CASE WHEN device_id = 'revoked-device-0001' THEN 1 ELSE NULL END, owner_proof_due = CASE WHEN device_id = 'owner-second-00001' THEN 1 END");
  // المالك عليه كلمة مرور لم يثبتها جهازه الثاني
  const password = db.prepare("INSERT INTO account_passwords (user_id, password_hash, salt, iterations, failed, locked_until, updated_at) VALUES (?, 'x', 'x', 1, 0, 0, 1)");
  const alive = db.prepare("UPDATE accounts SET lifecycle = 'ACTIVE', suspended_at = NULL, purge_after = NULL, archived_at = NULL, delete_requested_at = NULL, delete_requested_by = NULL");
  /** كل دور يبدأ كل نداء من الحال نفسها: نداء سابق (خروج، حذف) لا يغيّر حكم التالي. */
  const reset = () => { heal.run(); alive.run(); db.prepare('DELETE FROM account_pins').run(); db.prepare('DELETE FROM account_passwords').run(); password.run(ownerId); };
  /** كل صفوف العضو الآخر في كل جدول، بلا أرقام المزامنة. */
  const tables = (db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all() as Array<{ name: string }>).map((t) => t.name)
    .filter((name) => !name.startsWith('sqlite_'));
  const othersRows = () => {
    const out: string[] = [];
    for (const name of tables) for (const row of db.prepare(`SELECT * FROM "${name}"`).all() as Array<Record<string, unknown>>) {
      // «عضو أثق به» صف يملكه من أضافه، لا من أُضيف
      if (Object.values(row).includes(otherId) && row['trusted_user_id'] !== otherId) out.push(`${name} ${JSON.stringify(row)}`);
    }
    return out.sort().join('\n');
  };
  const body = { userId: otherId, ownerUserId: otherId, trustedUserId: otherId, targetUserId: otherId, to: otherId, user: otherId, id: 'conv-1', conversationId: 'conv-1', action: 'set', pin: '1357', password: 'matrix-password-1', mode: 'manga-local', name: 'اسم', ids: ['note-1'], invite: '*', ref: 'x', eventId: 'x', requestId: 'x', decision: 'approve' };
  const target = (path: string) => (path === '/v1/stats/' || path === '/v1/insights/' ? `${path}${otherId}` : path === '/v1/media/' ? `${path}${'a'.repeat(64)}` : path === '/v1/conversations/media/' ? `${path}${MATRIX_MEDIA}` : path === '/v1/conversations/media' ? `${path}?conv=dm:mx` : `${path}?user=${otherId}&userId=${otherId}&id=conv-1&conversation=conv-1&cursor=0`);
  return { env, db, send, tokens, reset, othersRows, body, target };
}

describe('المصفوفة: كل مسار مصنّف، وكل دور يأخذ حقه وحده', () => {
  const kindOf = new Map((Object.entries(CLASS) as Array<[Kind, string[]]>).flatMap(([kind, paths]) => paths.map((path) => [path, kind] as const)));

  it('كل مسار في كود الخادم مصنّف، ولا تصنيف لمسار لم يعد موجودًا', () => {
    const inCode = pathsInSource();
    expect(inCode.filter((path) => !kindOf.has(path))).toEqual([]);
    expect([...kindOf.keys()].filter((path) => !inCode.includes(path))).toEqual([]);
  });

  it('عضو، وجهاز مطرود، ومالك من جهاز لم يثبت كلمة مروره، ومالك أثبتها، وعميل قديم: كل مسار بكل طريقة', async () => {
    const realFetch = globalThis.fetch;
    globalThis.fetch = async () => { throw new TypeError('no network in tests'); };
    try {
      const w = await matrixWorld();
      const wrong: string[] = [];
      for (const [path, kind] of kindOf) {
        if (kind === 'prefix') continue;
        w.reset();
        const before = w.othersRows();
        for (const method of METHODS) {
          const url = w.target(path);
          const as = async (who: keyof typeof w.tokens | null, headers?: Record<string, string>) => {
            w.reset();
            return w.send(method, url, who && w.tokens[who], w.body, headers);
          };
          const say = (who: string, out: { status: number; text: string }) => wrong.push(`${method} ${path} (${kind}، ${who}) → ${out.status} ${out.text.slice(0, 80)}`);
          const member = await as('member');
          if (member.text.includes(SECRET_TEXT) || member.text.includes('mx-private')) say('عضو يرى بيانات غيره', member);
          if (member.status >= 500 && member.status !== 503) say('عضو: انهيار', member);
          if (kind === 'owner' && ok(member.status)) say('عضو', member);
          if (kind === 'gone' && ok(member.status)) say('متقاعد', member);
          const revoked = await as('revoked');
          if (kind !== 'public' && !SELF_REDUCING[path] && ok(revoked.status)) say('جهاز مطرود', revoked);
          const anonymous = await as(null);
          if (kind !== 'public' && ok(anonymous.status)) say('بلا دخول', anonymous);
          const limited = await as('ownerLimited');
          if ((kind === 'owner' || kind === 'secret') && path !== PROVES_ITSELF && path !== ASKS_ITSELF && limited.status !== 404 && !limited.text.includes('owner_password_required')) say('مالك، جهاز لم يثبت', limited);
          if ((path === PROVES_ITSELF || path === ASKS_ITSELF) && ok(limited.status)) say('مالك، جهاز لم يثبت', limited);
          const admin = await as('ownerAdmin');
          if (kind === 'owner' && (admin.status === 401 || admin.status === 403) && path !== PROVES_ITSELF) say('مالك إداري', admin);
          if (admin.text.includes(SECRET_TEXT) || admin.text.includes('mx-private')) say('مالك يرى بيانات عضو الخاصة', admin);
          const old = await as('member', { 'x-vantara-version': '0.0.100', 'x-vantara-platform': 'android', 'x-vantara-channel': 'stable' });
          // /v1/device/ مفتوح للنسخ القديمة: خروج من الأجهزة يُنقص الصلاحية ولا يزيدها
          if ((kind === 'owner' || kind === 'secret') && !path.startsWith('/v1/device/') && ok(old.status)) say('عميل قديم', old);
          if (old.status >= 500 && old.status !== 503) say('عميل قديم: انهيار', old);
          if (kind !== 'owner') {
            w.reset();
            // لا شيء مما سبق مسّ صف العضو الآخر (المالك الإداري وحده يديره، ومساراته مختبرة في admin.integration)
            const after = w.othersRows();
            if (after !== before) { wrong.push(`${method} ${path} (${kind}) غيّر بيانات عضو آخر: ${after.split('\n').filter((r) => !before.includes(r)).join(' | ').slice(0, 300)}`); break; }
          }
        }
        if (wrong.length > 60) break;
      }
      expect(wrong).toEqual([]);
    } finally { globalThis.fetch = realFetch; }
  }, 60_000);
});
