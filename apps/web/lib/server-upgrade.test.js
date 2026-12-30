/**
 * «من دخل الخادم مرة فهو فيه» (قرار المالك، 30 ديسمبر 2026): تحديث الخادم لا يطلب من أحد إثبات نفسه ثانية.
 * قاعدة على هجرات Stable 259 فيها مالك وأعضاء بأجهزة وجلسات حية، تُطبَّق عليها هجراتنا فوق البيانات، ثم يفتح التطبيق
 * الحقيقي (createSync بتخزين جهازه كما هو) على الخادم الجديد. كل ما بعد 0069 يدخل هنا وحده.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import worker, { hashDeviceSecret } from '../../../services/sync-worker/src/secure-index.ts';
import { sqliteEnv } from '../../../services/sync-worker/src/test-d1.ts';
import { updatePin } from '../../../services/sync-worker/src/accounts.ts';
import { updatePassword, hmacHex } from '../../../services/sync-worker/src/residency.ts';
import { mintIdentityToken } from '../../../packages/domain/src/index.ts';

const PEPPER = 'device-pepper-for-tests-only-32-chars-x';
const IDENTITY = 'identity-secret-for-tests-only-32-chars';
const BASE = 'https://srv.test';
const STABLE_259 = '0069_zzz';
const HEADERS = { 'x-vantara-channel': 'stable', 'x-vantara-platform': 'android', 'x-vantara-version': '0.0.259' };
const migrationsDir = join(import.meta.dirname, '../../../services/sync-worker/migrations');
const migrations = readdirSync(migrationsDir).filter((f) => f.endsWith('.sql')).sort();
const apply = (db, files) => { for (const f of files) db.exec(readFileSync(join(migrationsDir, f), 'utf8')); };

afterEach(() => { vi.doUnmock('./config.js'); delete globalThis.Capacitor; });

/** خادم على هجرات 259: القاعدة تُفرَّغ وتُبنى من الهجرات القديمة وحدها. */
function server259() {
  const t = sqliteEnv({ VANTARA_SESSION_SECRET: 'session-secret-that-is-at-least-32-characters', VANTARA_IDENTITY_SECRET: IDENTITY, VANTARA_DEVICE_PEPPER: PEPPER, ENFORCE_VERSION_GATE: '1', MIN_STABLE_ANDROID_VERSION: '0.0.240' });
  t.db.exec('PRAGMA foreign_keys = OFF');
  for (const { type, name } of t.db.prepare("SELECT type, name FROM sqlite_master WHERE type IN ('trigger', 'view', 'table') AND name NOT LIKE 'sqlite_%'").all()) t.db.exec(`DROP ${type} IF EXISTS "${name}"`);
  t.db.exec('PRAGMA foreign_keys = ON');
  apply(t.db, migrations.filter((f) => f < STABLE_259));
  return t;
}

const PEOPLE = [
  { name: 'owner_with_password', owner: true, password: 'owner-password-259', devices: 2 },
  { name: 'dahmi_no_code', devices: 1 },
  { name: 'member_pin', pin: '2468', devices: 1 },
  { name: 'member_password', password: 'member-password-259', devices: 1 },
  { name: 'member_both', password: 'both-password-259', pin: '1357', devices: 2 },
];

/** صفوف خادم حي على 259، وتخزين كل جهاز كما تركه التطبيق. `memberships`: خادم شخصي مؤسَّس؛ وإلا كالأصلي. */
async function liveServer({ bootstrapped }) {
  const t = server259();
  const now = Date.now();
  t.db.prepare('DELETE FROM accounts').run();
  const phones = [];
  for (const [i, person] of PEOPLE.entries()) {
    const userId = `00000000-0000-4000-8000-00000000000${i}`;
    t.db.prepare("INSERT INTO accounts (user_id, username, created_at, rev, badge, lifecycle) VALUES (?, ?, 1, 1, ?, 'ACTIVE')").run(userId, person.name, person.owner ? 'owner' : null);
    t.db.prepare("INSERT INTO profiles (user_id, display_name, field_revs, rev) VALUES (?, ?, '{}', 1)").run(userId, person.name);
    t.db.prepare("INSERT INTO settings (user_id, data, field_revs, rev) VALUES (?, '{}', '{}', 1)").run(userId);
    if (person.owner && bootstrapped) t.db.prepare("INSERT INTO server_bootstrap (id, server_id, join_policy, info_rev, bootstrapped_at, owner_user_id) VALUES (1, 'srv-live', 'owner_only', 1, 1, ?)").run(userId);
    for (let d = 0; d < person.devices; d += 1) {
      const deviceId = d === 0 ? `android:${`${i}${d}`.padStart(16, 'a')}` : `d-0000000${i}-0000-4000-8000-00000000000${d}`;
      const credential = `credential-of-${person.name}-${d}-0123456789abcdef`;
      const hash = await hashDeviceSecret(credential, PEPPER);
      t.db.prepare('INSERT INTO trusted_devices (device_id, user_id, credential_hash, created_at, last_used_at, revoked_at) VALUES (?, ?, ?, ?, ?, NULL)').run(deviceId, userId, hash, now - 90 * 86_400_000 + d, now);
      const memberToken = `${'0123456789abcdef'.repeat(2)}${i}${d}`;
      if (bootstrapped) t.db.prepare("INSERT INTO server_memberships (device_id, user_id, member_token_hash, status, approved_by, created_at, credential_hash) VALUES (?, ?, ?, 'ACTIVE', 'x', 1, ?)").run(deviceId, userId, await hmacHex(PEPPER, `member:${memberToken}`), hash);
      phones.push({ person, userId, deviceId, credential, memberToken });
    }
  }
  return { t, phones, now };
}

/** ما على الجهاز بعد أيام: جلسة محفوظة برمز انتهى (`expired`) أو سارٍ، وإذن PIN الذي أخذه يوم دخل. */
async function openApp({ t, now }, phone, { expired }) {
  const map = new Map();
  const set = (k, v) => map.set(k, String(v));
  const grant = `grant-of-this-phone-${phone.deviceId}`;
  if (phone.person.pin) t.db.prepare('UPDATE trusted_devices SET pin_grant_hash = ? WHERE device_id = ? AND user_id = ?').run(await hmacHex(PEPPER, `grant:${grant}`), phone.deviceId, phone.userId);
  const token = await mintIdentityToken({ userId: phone.userId, deviceId: phone.deviceId }, IDENTITY, expired ? now - 5 * 86_400_000 : now);
  set('vantara.device.id:srv-live', phone.deviceId);
  set('vantara.device.credential:srv-live', phone.credential);
  set('vantara.servers.v1', JSON.stringify([{ id: 'srv-live', url: BASE, name: 'العيال', membershipStatus: 'ACTIVE', memberToken: phone.memberToken }]));
  set('vantara.session.v1:srv-live', JSON.stringify({ token, user: { userId: phone.userId, username: phone.person.name, displayName: phone.person.name, pinDigits: phone.person.pin ? 4 : null, hasPassword: Boolean(phone.person.password) }, pinGrant: phone.person.pin ? grant : null, savedAt: 5 }));
  vi.resetModules();
  vi.doMock('./config.js', async (orig) => ({ ...(await orig()), clientVersionHeaders: () => ({ ...HEADERS }) }));
  globalThis.localStorage = { getItem: (k) => map.get(k) ?? null, setItem: set, removeItem: (k) => map.delete(k) };
  const refused = [];
  globalThis.fetch = async (url, init) => {
    const res = await worker.fetch(new Request(String(url), init), t.env, { waitUntil: () => {} });
    if (res.status === 403 || res.status === 404 || res.status === 410 || res.status === 426 || res.status >= 500) refused.push(`${init?.method ?? 'GET'} ${new URL(String(url)).pathname} ${res.status}`);
    return res;
  };
  const { createSync } = await import('./sync.js');
  const sync = createSync({ baseUrl: BASE, serverId: 'srv-live' });
  const asked = [];
  sync.setOwnerPrompt(async () => { asked.push('owner_password'); return false; });
  await sync.ready;
  return { sync, asked, refused };
}

describe('تحديث الخادم من Stable 259 فوق بيانات حية', () => {
  for (const bootstrapped of [true, false]) for (const expired of [false, true]) {
    it(`${bootstrapped ? 'خادم شخصي' : 'خادم من قبل التأسيس'}، ${expired ? 'والتطبيق مغلق منذ أيام' : 'والتطبيق مفتوح أثناء التحديث'}: كل جهاز يكمل حسابه بلا رمز ولا كلمة مرور ولا طلب`, async () => {
      const live = await liveServer({ bootstrapped });
      // كلمة المرور والرمز كما كتبتهما 259 (نفس الجداول والتجزئة)، بلا أعمدة ما بعدها
      const secrets = sqliteEnv({ VANTARA_DEVICE_PEPPER: PEPPER, VANTARA_IDENTITY_SECRET: IDENTITY });
      for (const { person, userId } of live.phones) {
        if (live.t.db.prepare('SELECT 1 FROM account_passwords WHERE user_id = ? UNION SELECT 1 FROM account_pins WHERE user_id = ?').get(userId, userId)) continue;
        secrets.db.prepare('INSERT OR IGNORE INTO accounts (user_id, username, created_at, rev) VALUES (?, ?, 1, 1)').run(userId, person.name);
        if (person.password) await updatePassword(new Request(BASE, { method: 'POST', body: JSON.stringify({ action: 'set', password: person.password }) }), secrets.env, { userId, deviceId: 'x' }, live.now);
        if (person.pin) await updatePin(secrets.env, live.now, userId, 'x', { action: 'set', pin: person.pin });
        for (const table of ['account_passwords', 'account_pins']) {
          const row = secrets.db.prepare(`SELECT * FROM ${table} WHERE user_id = ?`).get(userId);
          if (row) live.t.db.prepare(`INSERT INTO ${table} (${Object.keys(row).join(', ')}) VALUES (${Object.keys(row).map(() => '?').join(', ')})`).run(...Object.values(row));
        }
      }

      apply(live.t.db, migrations.filter((f) => f > STABLE_259));

      for (const phone of live.phones) {
        const { sync, asked, refused } = await openApp(live, phone, { expired });
        try {
          await sync.pull();
          const who = `${phone.person.name} (${phone.deviceId})`;
          expect(sync.lastError ?? null, who).toBeNull();
          expect([sync.signedIn, sync.locked, sync.user.userId], who).toEqual([true, false, phone.userId]);
          expect((await sync.accounts()).some((a) => a.userId === phone.userId), who).toBe(true);
          if (phone.person.owner) {
            expect([(await sync.adminCall('accounts')).status, (await sync.updateServerMeta({ name: 'العيال' })).status], who).toEqual([200, 200]);
          }
          expect(asked, who).toEqual([]);
          expect(refused, who).toEqual([]);
        } finally { sync.dispose(); }
      }
      expect(live.t.db.prepare("SELECT COUNT(*) AS n FROM membership_requests").get().n).toBe(0);
    });
  }
});
