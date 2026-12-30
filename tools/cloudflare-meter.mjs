#!/usr/bin/env -S node --experimental-transform-types --no-warnings
/**
 * كم يستهلك كل طلب من حصة Cloudflare: يشغّل Worker المزامنة الحقيقي على SQLite بكل الهجرات ويعدّ استعلامات D1 وصفوفها.
 *
 *   node --experimental-transform-types --no-warnings tools/cloudflare-meter.mjs [--json]
 *
 * الحساب تقدير لا فاتورة: SEARCH = الصفوف المعادة (صف على الأقل)، وSCAN = حجم الجدول المفترض في SIZES (مجموعة 15 عضوًا
 * بعد سنة). والكتابة = الصفوف المتغيرة × (1 + الفهارس المتأثرة) كما تعدّها D1. الفاتورة الحقيقية من `wrangler d1 insights`.
 */
import { mintIdentityToken } from '../packages/domain/dist/index.js';
import worker, { hashDeviceSecret } from '../services/sync-worker/src/secure-index.ts';
import { sqliteEnv } from '../services/sync-worker/src/test-d1.ts';

export const MEMBERS = 15;
const SIZES = { accounts: MEMBERS, profiles: MEMBERS, settings: MEMBERS, presence: MEMBERS, trusted_devices: 40, notify_devices: 25, server_bootstrap: 1, majlis_messages: 10_000, majlis_message_receipts: 100_000, majlis_reads: MEMBERS, majlis_receipts: 5_000, activity: 5_000, activity_receipts: 40_000, notifications: 8_000, works: 4_000, library: 3_000, progress: 25_000, chapter_marks: 40_000, chapter_reads: 40_000, usage_daily: 5_000, public_work_views: 4_000, work_views: 4_000, update_events: 20_000, latest_signals: 10_000, latest_backup_events: 60_000, applied_ops: 200_000, frames: 500, recommendations: 500, source_latest: 40, security_events: 50 };
const PEPPER = 'device-pepper-for-tests-only-32-chars-x', IDENTITY = 'identity-secret-for-tests-only-32-chars';

const { env, db } = sqliteEnv({ VANTARA_SESSION_SECRET: 'session-secret-that-is-at-least-32-characters', VANTARA_IDENTITY_SECRET: IDENTITY, VANTARA_DEVICE_PEPPER: PEPPER });
let bill = null;
const indexes = (table) => db.prepare(`PRAGMA index_list("${table}")`).all().map((i) => db.prepare(`PRAGMA index_info("${i.name}")`).all().map((c) => c.name));
function plan(sql, values) {
  try { return db.prepare(`EXPLAIN QUERY PLAN ${sql}`).all(...values).map((r) => r.detail); } catch { return []; }
}
function charge(sql, values, run) {
  if (!bill) return run();
  const steps = plan(sql, values), before = Number(db.prepare('SELECT total_changes() AS n').get().n);
  const out = run();
  const rows = Array.isArray(out) ? out.length : out && typeof out === 'object' && !('changes' in out) ? 1 : 0;
  let read = Math.max(1, rows);
  for (const step of steps) {
    const name = /^SCAN (\w+)/.exec(step)?.[1];
    if (!name || ['json_each', 'CONSTANT'].includes(name)) continue;
    const table = new RegExp(`(?:FROM|JOIN)\\s+(\\w+)\\s+(?:AS\\s+)?${name}\\b`, 'i').exec(sql)?.[1] ?? name;
    const size = SIZES[table] ?? 1;
    read += size;
    if (size > 100) bill.scans.add(`${table}(${size})`);
  }
  bill.queries++; bill.read += read;
  const changed = Number(db.prepare('SELECT total_changes() AS n').get().n) - before;
  if (changed) {
    const target = /(?:INTO|UPDATE|FROM)\s+(\w+)/i.exec(sql)?.[1] ?? '';
    const set = /\bSET\b([\s\S]*)$/i.exec(sql)?.[1] ?? '';
    const touched = indexes(target).filter((cols) => (/^\s*UPDATE/i.test(sql) ? cols.some((c) => new RegExp(`\\b${c}\\s*=`).test(set)) : true)).length;
    bill.written += changed * (1 + touched);
  }
  return out;
}
const prepare = (sql) => {
  const s = { sql, values: [], bind: (...v) => { s.values = v; return s; },
    first: async () => charge(sql, s.values, () => db.prepare(sql).get(...s.values) ?? null),
    all: async () => ({ results: charge(sql, s.values, () => db.prepare(sql).all(...s.values)), success: true, meta: {} }),
    run: async () => { const o = charge(sql, s.values, () => db.prepare(sql).run(...s.values)); return { results: [], success: true, meta: { changes: Number(o.changes) } }; } };
  return s;
};
env.DB = { prepare, async batch(list) {
  db.exec('BEGIN');
  try { const out = []; for (const s of list) out.push(/^\s*(SELECT|PRAGMA)/i.test(s.sql) ? await s.all() : await s.run()); db.exec('COMMIT'); return out; } catch (e) { db.exec('ROLLBACK'); throw e; }
} };

const now = Date.now(), people = [];
for (let i = 0; i < MEMBERS; i++) {
  const id = `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`, device = `meter-device-${i}`;
  db.prepare("INSERT OR IGNORE INTO accounts (user_id, username, created_at, rev, lifecycle) VALUES (?, ?, ?, 0, 'ACTIVE')").run(id, `member${i}`, now - 1e10);
  db.prepare('INSERT OR IGNORE INTO profiles (user_id, display_name, rev) VALUES (?, ?, 0)').run(id, `M${i}`);
  db.prepare('INSERT INTO trusted_devices (device_id, user_id, credential_hash, created_at, last_used_at) VALUES (?, ?, ?, ?, ?)').run(device, id, await hashDeviceSecret(`credential-${i}-00000000000000000`, PEPPER), now - 1e10, now);
  people.push({ id, device, token: await mintIdentityToken({ userId: id, deviceId: device }, IDENTITY, now) });
}
export async function call(person, method, path, body, authorization = `Bearer ${person.token}`) {
  bill = { queries: 0, read: 0, written: 0, scans: new Set() };
  const res = await worker.fetch(new Request(`https://sync.test${path}`, { method, headers: { authorization, 'content-type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}) }), env, { waitUntil() {} });
  const text = await res.text(), out = { ...bill, scans: [...bill.scans], status: res.status, bytes: text.length };
  bill = null;
  try { out.json = JSON.parse(text); } catch { /* */ }
  return out;
}
const [a, b] = people;
let seq = 0;
export const op = (kind, payload) => ({ ops: [{ opId: `meter-${++seq}`, kind, payload }] });
const day = new Date(now).toISOString().slice(0, 10);

const rows = [];
const measure = async (label, ...args) => { const r = await call(...args); rows.push({ label, ...r, json: undefined }); return r; };
let cursor = 0;
for (let i = 0; i < 40; i++) { const r = await call(a, 'GET', `/v1/sync?since=${cursor}`); cursor = r.json?.cursor ?? cursor; if (!r.json?.more) break; }
await call(a, 'GET', '/v1/pulse');
await call(b, 'POST', '/v1/ops', op('usage.add', { activeMs: 60_000, day }));
await measure('نبض', a, 'GET', '/v1/pulse');
await measure('حضور: إرسال', a, 'POST', '/v1/presence', { status: 'ONLINE', screen: 'HOME' });
await measure('حضور: إرسال بلا تغيير', a, 'POST', '/v1/presence', { status: 'ONLINE', screen: 'HOME' });
for (const p of people) await call(p, 'POST', '/v1/presence', { status: 'ONLINE', screen: 'HOME' });
await measure('حضور: قائمة', a, 'GET', '/v1/presence');
await measure('رفع وقت الاستخدام', b, 'POST', '/v1/ops', op('usage.add', { activeMs: 60_000, day }));
const woke = await measure('سحب صديق بعد رفع وقت غيره', a, 'GET', `/v1/sync?since=${cursor}`);
rows.at(-1).useful = Object.values(woke.json?.changes ?? {}).flat().length;
cursor = woke.json?.cursor ?? cursor;
await measure('سحب بلا جديد', a, 'GET', `/v1/sync?since=${cursor}`);
const time = (kind) => ({ opId: `meter-${++seq}`, kind, payload: { section: 'anime', seriesRef: 'anime:1', seriesTitle: 'T', day, activeMs: 30_000 } });
await call(b, 'POST', '/v1/ops', { ops: [time('usage.work'), time('usage.watch')] });
await measure('رفع وقت العمل', b, 'POST', '/v1/ops', { ops: [time('usage.work'), time('usage.watch')] });
await measure('رفع تقدم فصل', b, 'POST', '/v1/ops', op('progress.set', { seriesRef: 's:1', chapterKey: 's:1:2', page: 3, ratio: 0.5 }));
await measure('رفع موضع الحلقة', b, 'POST', '/v1/ops', op('position.set', { mediaKey: 'anime:1#ep:1', seriesRef: 'anime:1', positionMs: 60_000, durationMs: 1_400_000, at: Date.now() }));
await measure('آخر التحديثات', a, 'GET', '/v1/updates?section=manga&limit=100');
await measure('إشارات الأصحاب', a, 'GET', '/v1/latest/signals?after=0');
await measure('نسخة آخر التحديثات', a, 'GET', '/v1/latest/backup');
await measure('لقطات المصادر', a, 'GET', '/v1/source-latest');
const notify = await call(a, 'POST', '/v1/notify/device', {});
if (notify.json?.token) await call(a, 'GET', '/v1/notify/pending', null, `Notify ${notify.json.token}`);
if (notify.json?.token) await measure('إشعارات الخلفية', a, 'GET', '/v1/notify/pending', null, `Notify ${notify.json.token}`);

/**
 * ثلث الوقت قراءة (120 صفحة في الساعة)، وثلثه مشاهدة، وثلثه تصفح.
 * الميزانية: 40% من المجاني (الهامش 60%). الأرقام اليومية لمجموعة 15 عضوًا، كل واحد 3 ساعات والتطبيق ظاهر (ساعة منها بلا
 * لمس)، و25 جوالًا يفحص الإشعارات كل ربع ساعة، و4 أجهزة مفتوحة معًا في المتوسط. الافتراضات هنا لتُغيَّر لا لتُصدَّق.
 */
const cost = Object.fromEntries(rows.map((r) => [r.label, r]));
const CRON = 64;
/** `hours`: لكل عضو. `idle`: حصة الوقت بلا لمس. `together`: المفتوحة معًا. الأثقل: كل العشرة معًا يلمسون الشاشة طوال الوقت. */
export const USUAL = { members: MEMBERS, hours: 3, idle: 1 / 3, together: 4, phones: 25 };
export const TEN = { members: 10, hours: 3, idle: 1 / 3, together: 4, phones: 15 };
export const TEN_HEAVY = { members: 10, hours: 6, idle: 0, together: 10, phones: 15 };
export const TEN_EXTREME = { members: 10, hours: 10, idle: 0, together: 10, phones: 15 };
export const FREE = { requests: 100_000, read: 5_000_000, written: 100_000 }, SHARE = 0.4;
export const OLD_PACE = (IDLE) => ({ pulse: 240 * (1 - IDLE) + 60 * IDLE, beat: 144, usage: 30, work: 120, positions: 180, chapters: 120, safety: 12, friends: 720 * 0.1, notifyWrites: 2, sameBeats: 0 });
export const NEW_PACE = (IDLE) => ({ pulse: (240 - 144) * (1 - IDLE) + 12 * IDLE, beat: 144 * (1 - IDLE) + 48 * IDLE, usage: 6, work: 6, positions: 30, chapters: 40, safety: 2, friends: 300 * 0.1, notifyWrites: 2 / 96, sameBeats: 72 * (1 - IDLE) });
export function daily(paceOf, use = USUAL) {
  const pace = paceOf(use.idle), HOURS = use.members * use.hours;
  const chapters = pace.chapters / 3, watching = pace.positions / 3, busy = 2 / 3, n = use.phones * 96;
  // ما كتبه غيره بين نبضتين يُسحب مرة واحدة، فلا يزيد السحب عن عدد النبضات
  const asks = pace.pulse + pace.beat, wakes = asks * (1 - Math.exp(-(pace.usage + pace.work * busy + chapters + watching) * (use.together - 1) / asks));
  const perHour = [['نبض', pace.pulse], ['حضور: إرسال', pace.beat - pace.sameBeats], ['حضور: إرسال بلا تغيير', pace.sameBeats], ['رفع وقت الاستخدام', pace.usage], ['رفع وقت العمل', pace.work * busy], ['رفع تقدم فصل', chapters], ['رفع موضع الحلقة', watching], ['سحب صديق بعد رفع وقت غيره', wakes], ['سحب بلا جديد', pace.safety], ['حضور: قائمة', pace.friends], ['آخر التحديثات', 12], ['إشارات الأصحاب', 12], ['نسخة آخر التحديثات', 12]];
  const sum = (key) => perHour.reduce((t, [label, count]) => t + count * (key ? cost[label][key] : 1), 0) * HOURS;
  return { requests: Math.round(sum() + n + CRON), read: Math.round(sum('read') + n * cost['إشعارات الخلفية'].read), written: Math.round(sum('written') + n * pace.notifyWrites) };
}
const budget = { قبل: daily(OLD_PACE), بعد: daily(NEW_PACE), 'عشرة × 3 ساعات': daily(NEW_PACE, TEN), 'عشرة × 6 ساعات لمس معًا': daily(NEW_PACE, TEN_HEAVY), 'عشرة × 10 ساعات لمس معًا': daily(NEW_PACE, TEN_EXTREME) };
if (process.argv.includes('--json')) console.log(JSON.stringify(rows, null, 1));
else for (const r of rows) console.log(`${r.status}  q=${String(r.queries).padStart(3)}  read=${String(r.read).padStart(6)}  write=${String(r.written).padStart(3)}  bytes=${String(r.bytes).padStart(6)}  ${r.label}${r.useful != null ? ` [صفوف مفيدة: ${r.useful}]` : ''}${r.scans.length ? `  SCAN ${r.scans.join(' ')}` : ''}`);
if (!process.argv.includes('--json')) for (const [name, day] of Object.entries(budget)) {
  console.log(`${name}: ` + Object.entries(day).map(([k, v]) => `${k} ${v.toLocaleString('en')} = ${(v / FREE[k] * 100).toFixed(1)}%`).join('   '));
}
