/**
 * ترقية Stable الحقيقية (شرط المالك، 31 ديسمبر 2026): النسخة المنشورة الآن على المحاكي، وفيها حساب وبيانات كتبها كودها هي،
 * ثم النسخة المرشحة الموقّعة فوقها كما يصل التحديث لجوال المستخدم. يُحكم بما بقي: المكتبة كلها، والتقدم بموضعه ووقته، والمفضلة،
 * والتقييم، وموضع المشاهدة، وسجل آخر التحديثات، وضبط الجهاز. وبأن التطبيق فتح على حساب صاحبه لا على الترحيب، وبلا خطأ.
 *
 *   OLD_APK=…/published.apk APK=…/candidate.apk node tools/apk-journeys/stable-upgrade.mjs
 *
 * لا يثبت حساب خادم حقيقي ولا جوالًا حقيقيًا.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { calm, killedWithGoogle } from './calm.mjs';
import { VISIBLE_FN } from './visible.mjs';
import { appPage } from './webview.mjs';

const PKG = 'com.vantara.app';
const OUT = process.env.APK_JOURNEYS_OUT || 'apk-journeys-evidence';
const { _android: android } = await import(process.env.VANTARA_PLAYWRIGHT_MODULE || 'playwright');
mkdirSync(OUT, { recursive: true });
const [device] = await android.devices();
if (!device) throw new Error('لا محاكي متصل');
const shell = async (c) => (await device.shell(c)).toString().trim();
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const code = async () => Number(/versionCode=(\d+)/.exec(await shell(`dumpsys package ${PKG}`))?.[1]);
const start = async () => {
  await shell(`am start -W -n ${PKG}/com.vantara.app.MainActivity`);
  const page = await appPage(device, PKG, 60_000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e?.message ?? e)));
  await page.waitForFunction(() => document.readyState === 'complete' && document.querySelector('#root')?.firstElementChild, null, { timeout: 60_000 });
  return { page, errors };
};
/** لماذا ماتت العملية: انهيار التطبيق، أو من أغلقها. بلا هذا لا يُعرف عطل التطبيق من حال المحاكي. */
const autopsy = async () => {
  const log = await shell(`logcat -d -v time -t 8000`);
  writeFileSync(join(OUT, 'upgrade-logcat.txt'), log);
  const lines = log.split('\n').filter((l) => /FATAL|AndroidRuntime|am_crash|am_kill|am_proc_died|has died|Killing \d+|Fatal signal|ANR in|Force stopping|lowmemorykiller|chromium.*(FATAL|ERROR:)/.test(l) && /vantara|AndroidRuntime|chromium/.test(l));
  console.log(`التطبيق الآن: pid=${await shell(`pidof ${PKG}`) || 'ميت'}\n  ${lines.slice(-30).map((l) => l.slice(0, 260)).join('\n  ')}`);
  await device.screenshot({ path: join(OUT, 'upgrade-failed.png') }).catch(() => {});
};
process.on('uncaughtException', async (error) => { console.log('✗ ' + (error?.stack ?? error)); await autopsy().catch((e) => console.log('لا سجل: ' + e.message)); process.exit(1); });
const stop = async () => { await shell('input keyevent HOME'); await wait(3000); await shell(`am force-stop ${PKG}`); };

const COUNT = 600, AT = Date.now() - 40 * 86_400_000;
/** بكود النسخة التي في الصفحة، أيًا كانت. `write`: تُنشئ الحساب وتكتب. وفي الحالين ترجع ما يراه حسابه. */
const account = async ({ count, at, userId = null }) => {
  const [{ createSync }, residency, { openLatestStore }, { collectPassport }] = await Promise.all([import('/lib/sync.js'), import('/lib/residency.js'), import('/lib/latest-store.js'), import('/lib/backup.js')]);
  const fresh = !userId;
  if (fresh) {
    const made = residency.createLocalAccount({ displayName: 'ترقية' });
    if (!made.ok) throw new Error(made.error);
    userId = made.account.userId;
  }
  const mine = residency.getLocalAccount(userId);
  if (!mine) return { userId, lost: true };
  const sync = createSync({ baseUrl: '', localMode: true });
  await sync.enterLocalAccount({ userId, username: 'upgrade', displayName: mine.displayName });
  const latest = openLatestStore({ account: `local:${userId}` });
  if (fresh) {
    for (let i = 0; i < count; i++) {
      sync.enqueue('library.add', { seriesRef: `ext:up-${i}`, seriesTitle: `عمل ${i}`, at: at + i }, { requireDurable: true });
      if (i % 100 === 99) await sync.push({ force: true });
    }
    sync.enqueue('favorite.set', { seriesRef: 'ext:up-7', member: true }, { requireDurable: true });
    sync.enqueue('rating.set', { seriesRef: 'ext:up-7', score: 9 }, { requireDurable: true });
    sync.enqueue('progress.set', { chapterKey: 'ext:up-7#n:12', seriesRef: 'ext:up-7', page: 23, ratio: 0.6, at }, { requireDurable: true });
    sync.enqueue('position.set', { mediaKey: 'anime:21#ep:4', seriesRef: 'anime:21', positionMs: 90_000, durationMs: 1_400_000, at }, { requireDurable: true });
    await sync.push({ force: true });
    await latest.putEvents(Array.from({ length: 40 }, (_, i) => ({ id: `ext:up-${i}|c:3`, work: `ext:up-${i}`, section: 'manga', kind: 'chapter', season: null, number: 3, title: `عمل ${i}`, at: at + i, publishedAt: at + i, firstSeenAt: at + i, observedAdvance: true, sources: [{ s: 'journey' }] })), { origin: 'friend' });
    localStorage.setItem('vantara.journey.setting', 'كما هو');
    residency.setResidency({ mode: residency.RESIDENCY_MODES.LOCAL_ACCOUNT, serverId: null, accountId: userId });
  }
  // الجواز يجمع كل بيانات الحساب بكود النسخة نفسها: عدد كل نوع، وما كُتب للعمل السابع بقيمه
  const { data } = await collectPassport({ sync }), one = (list, ...keys) => (list ?? []).filter((r) => /up-7(#|$)|anime:21/.test(`${r.seriesRef ?? ''}${r.chapterKey ?? ''}${r.mediaKey ?? ''}`)).map((r) => keys.map((k) => r[k] ?? null).join('|')).sort();
  const out = {
    userId, name: mine.displayName, pending: sync.pendingWrites, counts: Object.fromEntries(Object.entries(data).filter(([, v]) => Array.isArray(v) && v.length).map(([k, v]) => [k, v.length])),
    titled: data.library.filter((r) => /^عمل \d+$/.test(r.title ?? r.seriesTitle ?? '')).length, progress: one(data.progress, 'chapterKey', 'page', 'ratio'), position: one(data.positions, 'mediaKey', 'positionMs'), rating: one(data.ratings, 'score'),
    // ما كتبته القديمة بعينه: الكاشف يضيف جديدًا حقيقيًا من الشبكة بعد الترقية (43 بعد 40)، وهذا ليس تغيّرًا في بياناته
    latest: (await Promise.all(Array.from({ length: 40 }, (_, i) => latest.getEvent(`ext:up-${i}|c:3`)))).filter((e, i) => e?.title === `عمل ${i}` && e.at === at + i).length, setting: localStorage.getItem('vantara.journey.setting'),
  };
  sync.dispose();
  return out;
};

/** كل ما كان عند القديمة بعدده وقيمه. نوع جديد تضيفه الجديدة ليس نقصًا. */
const same = (kept, got) => Object.entries(kept.counts).every(([k, n]) => got.counts?.[k] === n) && ['userId', 'name', 'titled', 'latest', 'setting'].every((k) => got[k] === kept[k]) && ['progress', 'position', 'rating'].every((k) => JSON.stringify(got[k]) === JSON.stringify(kept[k]));

/** خطوة كاملة: يفتح التطبيق ويقرأ أو يكتب. أغلقه النظام مع خدمات جوجل (بدليل السجل)؟ يهدأ الجهاز وتُعاد مرة. أي سبب آخر يُسقط. */
async function steady(step, retry = false) {
  const started = Date.now();
  try { app = await start(); return await step(app.page); } catch (error) {
    if (retry || !(await killedWithGoogle(device, PKG, started))) throw error;
    console.log('  أغلقه النظام مع خدمات جوجل، تُعاد الخطوة');
    await calm(device);
    return steady(step, true);
  }
}
let app = null;

await device.installApk(process.env.OLD_APK);
await shell(`pm clear ${PKG}`);
await calm(device);
const oldCode = await code();
const args = { count: COUNT, at: AT };
const before = await steady(async (page) => { await page.evaluate(() => localStorage.clear()); return page.evaluate(account, args); });
await stop();
// القديمة نفسها تفتح الحساب بعد إعادة التشغيل: البيانات على القرص قبل الترقية
const mine = { ...args, userId: before.userId };
const kept = await steady((page) => page.evaluate(account, mine));
await device.screenshot({ path: join(OUT, 'stable-before.png') });
await stop();
if (kept.counts?.library !== COUNT || kept.latest !== 40 || kept.progress.length !== 1 || kept.position.length !== 1 || kept.rating[0] !== '9') throw new Error('القديمة لم تحفظ ما كُتب: ' + JSON.stringify(kept));

await device.installApk(process.env.APK);
const newCode = await code();
if (!(newCode > oldCode)) throw new Error(`النسخة لم ترتفع: ${oldCode} ← ${newCode}`);
let bootMs = 0, face = null, translation = null;
/** ترجمة المانجا في Stable (قرار المالك، 1 يناير 2027): موجودة بمحركها، ومطفأة حتى يشغّلها صاحب الجوال. */
const translationState = async () => {
  const [{ supports }, { readTranslateSettings }] = await Promise.all([import('/lib/capabilities.js'), import('/lib/translate-settings.js')]);
  return { offered: supports('translation'), on: readTranslateSettings().enabled, engine: Boolean(globalThis.Capacitor?.isPluginAvailable?.('Translation')) };
};
const after = await steady(async (page) => {
  const opened = Date.now();
  await page.waitForFunction(() => !document.querySelector('#root > .gate--boot'), null, { timeout: 60_000 });
  bootMs = Date.now() - opened;
  await wait(4000);
  face = await page.evaluate((src) => { const visible = eval(src); return { welcome: visible(document.querySelector('.vwel__eyebrow')), text: document.querySelector('#root').innerText.replace(/\s+/g, ' ').slice(0, 160), nodes: document.querySelectorAll('#root *').length }; }, `(${VISIBLE_FN})`);
  await device.screenshot({ path: join(OUT, 'stable-after.png') });
  translation = await page.evaluate(translationState);
  return page.evaluate(account, mine);
});
await stop();
// والجديدة بعد إغلاقها: الترقية انتهت ولا تتكرر
const again = await steady((page) => page.evaluate(account, mine));
const crash = await shell(`logcat -b crash -d | grep -c 'Process: ${PKG}'`).catch(() => '0');
writeFileSync(join(OUT, 'stable-upgrade.json'), JSON.stringify({ oldCode, newCode, bootMs, face, translation, kept, after, again, errors: app.errors, crash }, null, 2));
console.log(JSON.stringify({ oldCode, newCode, bootMs, face, translation, after }));
for (const [when, got] of [['بعد الترقية', after], ['بعد إعادة فتحها', again]]) if (!same(kept, got)) throw new Error(`بيانات تغيّرت ${when}: ${JSON.stringify({ kept, got })}`);
if (face.welcome || face.nodes < 40) throw new Error('الجديدة لم تفتح على حسابه: ' + JSON.stringify(face));
if (!translation.offered || !translation.engine || translation.on) throw new Error('ترجمة المانجا في Stable: ' + JSON.stringify(translation));
if (app.errors.length || Number(crash)) throw new Error('أخطاء بعد الترقية: ' + JSON.stringify({ errors: app.errors, crash }));
console.log(`✓ ترقية Stable من ${oldCode} إلى ${newCode}: ${after.counts.library} عملًا وكل بياناته كما كانت، وفتحت خلال ${bootMs}ms`);
await device.close();
