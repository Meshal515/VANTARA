/**
 * رحلات APK على محاكي أندرويد (قاعدة المالك، 4 ديسمبر 2026): نسخة Debug الحقيقية داخل Android WebView الحقيقي، وكل
 * رحلة تقيس ما يراه المستخدم: ظاهر على الشاشة (حجم وشفافية ولا شيء فوقه) وفي وقته. كل تغيير في سلوك APK يضيف
 * رحلته هنا في الدفعة نفسها (AGENTS.md).
 *
 *   VANTARA_PLAYWRIGHT_MODULE=…/playwright/index.mjs APK=…/app-debug.apk node tools/apk-journeys/run.mjs
 *
 * يكتب الأدلة (لقطات، أزمنة، أخطاء) في APK_JOURNEYS_OUT ويخرج برمز غير صفري عند أي فشل.
 */
import { appPage } from './webview.mjs';
import { calm, killedWithGoogle } from './calm.mjs';
import { mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { boot as mountShell } from '../ui-qa/rig.mjs';
import { closeFriends, openLongGroup, mountFriends, readFriends } from './friends-stage.mjs';
import { mountSealed, readSealed, saraReads, saraSays, saraSendsFrame, unmountSealed } from './sealed-stage.mjs';
import { mountRoom, readRoom, unmountRoom } from './room-stage.mjs';
import { downloadHalf, failDownload, mountUpdate, readUpdate } from './update-stage.mjs';
import { addonRows, measureLayout, closeBanner, closeMangaBanner, mountBanner, mountMangaBanner, openSeasons, openingUnderLoad, quietPage, readBanner, readHome, readHomeRows, readMangaBanner } from './design-stage.mjs';
import { recoverWatchJourney } from './watch-stage.mjs';
import { journeyNames, needsAccount, partOf } from './parts.mjs';
import { backJourney } from './back-stage.mjs';
import { closeCards, mountCards, readCards } from './cards-stage.mjs';
import { emptyStorage, fillStorage, readAfterMove } from './storage-stage.mjs';
import { copyAccount, readHero, watchHero } from './account-copy-stage.mjs';
import { closeLanguages, forgetLanguages, nodes, openLanguages, playLanguages, raiseLanguage, linkBack, linkBridge, readLanguages, savedLanguages, setWatching, listenVolume, releaseVolume, torrentTune, volumeTurns } from './tune-stage.mjs';
import { farRows, foldStories, healPictures, readLook, setBlack } from './look-stage.mjs';
import { armDiscover, closeDiscover, mountDiscover, quickReturn, readDiscover, searchOnSection, searchWithoutNet } from './discover-stage.mjs';
import { closeMoment, mountMoment, pixels, readMoment } from './moment-stage.mjs';
import { closeEnglish, mountEnglish, readEnglish } from './english-stage.mjs';
import { switchTenTimes } from './switch-stage.mjs';
import { judgeReport, reportFromSettings, reportToServer } from './report-stage.mjs';
import { endReturn, returnAfterAbsence } from './latest-stage.mjs';
import { pasteWrongKey, translateJourney } from './translate-stage.mjs';
import { closeServerStage, mountEmptyServers, mountMembers, readButtons, runEntryFaces } from './server-stage.mjs';
import { mountReturn, readWelcomeWall, runChooser } from './entry-stage.mjs';
import { SET_JOURNEY, arrangeHome, closeSetOrder, forgetArranged, leaveLook, mountPicks, mountSetOrder, openLook, openRights, pickLook, placeSet, placeTile, readArranged, readPick, readSetOrder, seeSet, seeTile } from './settings-stage.mjs';
import { askRemovedAddon, closeRepositoryQuestion, closeSiteCheck, installRealSource, mountRepositoryQuestion, mountSiteCheck, openRealSource, readRepositoryQuestion, readSiteCheck, restartRepositoryQuestion } from './addons-stage.mjs';
import { closeAddons, mountAddons, readAddonSwitch, searchAvailable, switchRealSource } from './ag2-addons-stage.mjs';
import { closeStats, mountStats, readStats } from './ag2-history-stage.mjs';
import { clearDownloads, plantDownloads, readDownloads } from './ag2-downloads-stage.mjs';
import { coverBand, sceneBand } from './band-stage.mjs';
import { longList } from './long-stage.mjs';
import { listAtRest, whileBusy } from './free-stage.mjs';
import { closeEntryStage, runFacesFirst, runJoinAndInvite, runNoJump } from './ag2-entry-stage.mjs';
import { flipThenTouch, reach } from './reach-stage.mjs';
import { slowSeam } from './line-stage.mjs';
import { PROBES, stats, until, homeSettled, pageSettled, pixelNotes } from '../ui-qa/seen.mjs';
import { VISIBLE_FN } from './visible.mjs';
import { oneMotion } from './ag3-motion-stage.mjs';
import { staysSeen } from './steady-stage.mjs';
import { openFast } from './ag3-build-stage.mjs';
import { catalogueJourney, searchJourney, slippingRows } from './catalogue-stage.mjs';
import { clearPeak, peakFaces, voiceFaces } from './peak-stage.mjs';

const PKG = 'com.vantara.app.debug';
const OUT = process.env.APK_JOURNEYS_OUT || 'apk-journeys-evidence';
const { _android: android } = await import(process.env.VANTARA_PLAYWRIGHT_MODULE || 'playwright');
mkdirSync(OUT, { recursive: true });


/**
 * أغلفة البطاقات الظاهرة في الشاشة: لكل صورة متى صارت مرسومة وظاهرة. يرجع الأزمنة (من بدء القياس) لكل غلاف ظهر،
 * وعدد البطاقات التي بقيت بلا غلاف حتى انتهاء المهلة.
 */
export async function measureCovers(page, { selector = 'img', timeoutMs = 20_000 } = {}) {
  return page.evaluate(async ({ selector, timeoutMs, visibleSrc }) => {
    const visible = eval(visibleSrc);
    const start = performance.now();
    const seen = new Map();
    const ready = (img) => img.complete && img.naturalWidth > 0 && visible(img);
    while (performance.now() - start < timeoutMs) {
      for (const img of document.querySelectorAll(selector)) {
        if (!seen.has(img) && ready(img)) seen.set(img, Math.round(performance.now() - start));
      }
      await new Promise((r) => setTimeout(r, 100));
    }
    const slots = [...document.querySelectorAll(selector)].filter((img) => visible(img.parentElement ?? img));
    return { shown: [...seen.values()].sort((a, b) => a - b), pending: slots.filter((img) => !seen.has(img)).length };
  }, { selector, timeoutMs, visibleSrc: VISIBLE_FN });
}

const results = [];
/** `JOURNEYS`: نمط يختار رحلات بأسمائها، لتشخيص واحدة بلا انتظار البقية. فارغ = كلها، وهو وحده ما يُحسب نجاحًا. */
// «نمط@تجربة» (تشخيص): التجربة تُطفئ شيئًا واحدًا في الرسم لمعرفة ما يُسقط المحاكي
const [ONLY_TEXT, LAB = ''] = (process.env.JOURNEYS ?? '').split('@');
const LAB_CSS = {
  noscene: '.hs-scene,.hs-lead-box,.hs-art,.hs-amb,.hs-side{display:none!important}',
  nofilter: '*,*::before,*::after{filter:none!important;backdrop-filter:none!important;-webkit-backdrop-filter:none!important}',
  nomask: '*,*::before,*::after{mask:none!important;-webkit-mask:none!important;mix-blend-mode:normal!important;clip-path:none!important}',
  nolayers: '*,*::before,*::after{will-change:auto!important;perspective:none!important;transform-style:flat!important}',
};
const step = (text) => LAB && console.log(`  ${LAB}: ${text}`);
const ONLY = ONLY_TEXT ? new RegExp(ONLY_TEXT) : null;
/**
 * `JOURNEY_PART`: «1/3» جزء متصل من الرحلات بترتيبها، كل جزء على محاكي وحده في الوقت نفسه (apk-journeys.yml). الأجزاء معًا كل الرحلات:
 * العدد يُقرأ من هذا الملف نفسه، فرحلة جديدة تدخل جزءًا بلا إعداد.
 */
const [PART, PARTS] = /^\d+\/\d+$/.test(process.env.JOURNEY_PART ?? '') ? process.env.JOURNEY_PART.split('/').map(Number) : [1, 1];
const NAMES = journeyNames(readFileSync(new URL(import.meta.url), 'utf8'));
let asked = 0;
const mine = (n) => partOf(n, NAMES.length, PARTS) === PART;
/**
 * القشرة تُركَّب بعد أن يرسم التطبيق نفسه أول شاشاته. على جهاز بطيء كان يرسم الترحيب بعدنا فوق ما ركّبناه، فتسقط الرحلة على زر
 * لم يعد موجودًا (المحاكي وخدمات جوجل تعيد تشغيل نفسها، 31 ديسمبر 2026).
 */
async function boot(page, options) {
  await page.waitForFunction(() => document.querySelector('#root')?.firstElementChild && !document.querySelector('#root > .gate--boot'), null, { timeout: 45_000 });
  await mountShell(page, options);
}
async function journey(name, run) {
  if (!mine(asked++)) return;
  if (ONLY && !ONLY.test(name)) return;
  await attempt(name, run);
  // مسرح رحلة سقطت في منتصفها يبقى غطاءً فوق الشاشة، فتسقط بعده رحلات سليمة (31 ديسمبر 2026: واحدة أسقطت ثلاثًا)
  await (async () => { const page = await appPage(device, PKG, 5_000); await page.evaluate(() => { for (const n of document.querySelectorAll('body > [id$="Stage"]')) n.remove(); }); })().catch(() => {});
}
/** أطول رحلة سليمة دقيقتان. ما تجاوز أربعًا عالق: يسقط بدليله ولا يحبس ما بعده (رحلة علقت 12 دقيقة بلا سطر واحد، 31 ديسمبر 2026). */
const JOURNEY_LIMIT = 240_000;
const inTime = (work) => { let t; return Promise.race([work, new Promise((_, no) => { t = setTimeout(() => no(new Error(`علقت أكثر من ${JOURNEY_LIMIT / 60_000} دقائق`)), JOURNEY_LIMIT); })]).finally(() => clearTimeout(t)); };
/**
 * التطبيق على رئيسيته، من أي شاشة تركته عليها الرحلة قبلها: زر الرجوع كما يفعل المستخدم، وإلا إقلاع. كانت كل رحلة تنتظر الرئيسية
 * وحدها، فرحلة تنتهي في «الإضافات» تُسقط خمسًا سليمة بعدها (31 ديسمبر 2026).
 */
async function homePage() {
  const at = async (page, ms) => page.waitForFunction(() => document.querySelector('#home.active'), null, { timeout: ms }).then(() => true, () => false);
  let page = await appPage(device, PKG, 60_000);
  if (await at(page, 6_000)) return page;
  for (let i = 0; i < 4; i += 1) { await device.shell('input keyevent KEYCODE_BACK'); page = await appPage(device, PKG, 60_000); if (await at(page, 1_500)) return page; }
  await device.shell(`am force-stop ${PKG}`); await device.shell(`am start -W -n ${PKG}/com.vantara.app.MainActivity`);
  page = await appPage(device, PKG, 60_000);
  await page.waitForFunction(() => document.querySelector('#home.active'), null, { timeout: 45_000 });
  return page;
}
/** رئيسية المانجا وفيها بطاقات: الرئيسية تبقى على القسم الذي تركته الرحلة قبلها. */
async function mangaHome() {
  const page = await homePage();
  if ((await page.evaluate(() => document.querySelector('.v35').dataset.section)) !== 'manga') { await page.evaluate(() => document.getElementById('sectionSwitch').click()); await page.waitForTimeout(700); await page.evaluate(() => document.querySelector('#secOpt-manga').click()); }
  await page.waitForFunction(() => document.querySelector('.page.active .work-card')?._work, null, { timeout: 45_000 });
  return page;
}
async function attempt(name, run, retry = false) {
  const started = Date.now();
  try {
    const detail = await inTime(run());
    results.push({ name, ok: true, ms: Date.now() - started, ...detail });
    console.log(`✓ ${name} (${Date.now() - started}ms)`);
  } catch (error) {
    // الرحلة تُعاد مرة، والسبب يُكتب
    if (!retry && await killedWithGoogle(device, PKG, started)) {
      console.log(`  أغلقه النظام مع خدمات جوجل، تُعاد: ${name.slice(0, 60)}`);
      await calm(device);
      await device.shell(`am start -W -n ${PKG}/com.vantara.app.MainActivity`);
      return attempt(name, run, true);
    }
    results.push({ name, ok: false, ms: Date.now() - started, error: String(error?.message ?? error) });
    console.log(`✗ ${name}: ${error?.message ?? error}`);
    await evidence(results.length);
  }
}

/** حال الجهاز لحظة سقوط رحلة: التطبيق حي أم مات ولماذا، وما على الشاشة. بلا هذا لا يُعرف عطل التطبيق من عطل الربط. */
async function evidence(n) {
  const shell = async (command) => (await device.shell(command).catch((e) => String(e?.message ?? e))).toString().trim();
  const died = (await shell('logcat -d -v time -t 6000')).split('\n');
  writeFileSync(join(OUT, `failed-${n}-logcat.txt`), died.join('\n'));
  console.log(`  الجهاز: pid=${await shell(`pidof ${PKG}`) || 'التطبيق ميت'} | ${(await shell('dumpsys activity activities | grep -m1 ResumedActivity')).slice(0, 160)} | webview=${await shell('grep -a webview_devtools /proc/net/unix | wc -l')}`);
  for (const line of died.filter((l) => /FATAL EXCEPTION|AndroidRuntime.*(Exception|Error|at com\.vantara)|ANR in|am_crash|has died|Fatal signal|chromium.*FATAL/.test(l)).slice(-12)) console.log(`  ${line.slice(0, 220)}`);
  await device.screenshot({ path: join(OUT, `failed-${n}.png`) }).catch(() => {});
}

/** هل النص على شاشة الجهاز فعلًا، كما يقرؤه قارئ الشاشة في أندرويد (بلا WebView ولا Playwright)؟ أول قراءة توقظ شجرة الوصول، فتُعاد. */
async function onScreen(text) {
  for (let i = 0; i < 3; i += 1) {
    const xml = (await device.shell('uiautomator dump /sdcard/journey-ui.xml >/dev/null 2>&1; cat /sdcard/journey-ui.xml').catch(() => '')).toString();
    if (xml.includes(text)) return true;
    await new Promise((r) => setTimeout(r, 1500));
  }
  return false;
}

/** المحاكي قد يقلع ولا يجيب (1 يناير 2027: 40 دقيقة صمت قبل أول رحلة). حدّ يقول أي خطوة وقفت، بدل أن تأكل المهلة كلها. */
const within = (what, ms, work) => { let t; return Promise.race([work, new Promise((_, no) => { t = setTimeout(() => no(new Error(`${what}: لا رد من المحاكي خلال ${ms / 1000} ث`)), ms); })]).finally(() => clearTimeout(t)); };
console.log('تجهيز المحاكي');
const [device] = await within('الاتصال', 60_000, android.devices());
if (!device) throw new Error('لا محاكي متصل');
if (process.env.APK) await within('تثبيت النسخة', 240_000, device.installApk(process.env.APK));
await device.shell(`pm clear ${PKG}`);
// رحلة «التثبيت الجديد» هي من يفتح التطبيق للبقية: فلتر لا يشملها يفتحه بنفسه ويصل لشاشة الترحيب مثلها
if (PART > 1 || (ONLY && !ONLY.test('تثبيت جديد'))) {
  const open = async (retry = false) => {
    const started = Date.now();
    await device.shell(`am start -W -n ${PKG}/com.vantara.app.MainActivity`);
    try {
      await (await appPage(device, PKG, 60_000)).waitForFunction(`(${VISIBLE_FN})(document.querySelector('.vwel__eyebrow'))`, null, { timeout: 45_000 });
    } catch (error) {
      // الشاشة ظاهرة على الجهاز وأداة الفحص متصلة بصفحة WebView أخرى (31 ديسمبر 2026: صورة الشاشة فيها الترحيب كاملًا ويُرسم 50 إطارًا، والأداة
      // تنتظره 45 ثانية). يشهد به أندرويد نفسه لا نحن: قارئ الشاشة يقرأ زر الترحيب. بلا هذه الشهادة يسقط الجزء كما كان
      if (!retry && await onScreen('ادخل مع أصحابك')) { console.log('  التطبيق ظاهر على الجهاز والأداة اتصلت بغير صفحته، يُفتح من جديد'); await device.shell(`am force-stop ${PKG}`); return open(true); }
      // كان الجزء كله يسقط هنا بلا سطر واحد عن حال الجهاز (31 ديسمبر 2026)
      if (!retry && await killedWithGoogle(device, PKG, started)) { console.log('  أغلقه النظام مع خدمات جوجل عند الفتح، يُعاد'); await calm(device); return open(true); }
      console.log(`✗ فتح التطبيق قبل الرحلات: ${error?.message ?? error}`);
      await evidence(0);
      throw error;
    }
  };
  await open();
  // ما تتركه رحلة الحساب للبقية: حساب له سجل مشاهدة. التشخيص باسم رحلة يبدأ من الترحيب كما كان
  if (!ONLY && needsAccount(NAMES, { part: PART, parts: PARTS })) { await within('حساب الجزء', 180_000, recoverWatchJourney({ device, pkg: PKG })); console.log('  الجزء يبدأ بالحساب الذي تتركه رحلة «مشاهدة ماتت»'); }
}

await journey('تثبيت جديد: شاشة الترحيب تظهر للمستخدم بلا أخطاء، والتطبيق بلا خادم مدمج', async () => {
  const launchedAt = Date.now();
  await device.shell(`am start -W -n ${PKG}/com.vantara.app.MainActivity`);
  const page = await appPage(device, PKG, 60_000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e?.message ?? e)));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.waitForFunction(`(${VISIBLE_FN})(document.querySelector('.vwel__eyebrow'))`, null, { timeout: 45_000 });
  const visibleMs = Date.now() - launchedAt;
  const endpoint = await page.evaluate(() => JSON.parse(localStorage.getItem('vantara.endpoints') ?? '{}').sync ?? '');
  await page.screenshot({ path: join(OUT, 'welcome.png') });
  if (endpoint) throw new Error(`تثبيت جديد يحمل عنوان خادم: ${endpoint}`);
  // أخطاء الشبكة الخارجية (مصادر) ليست عطل التطبيق؛ أخطاء JavaScript هي
  const jsErrors = errors.filter((e) => !/net::|Failed to load resource|ERR_/.test(e));
  if (jsErrors.length) throw new Error(`أخطاء JavaScript: ${jsErrors.slice(0, 3).join(' | ')}`);
  return { visibleMs };
});

// المالك، 2 يناير 2027: «لقيت مصادر جاهزة… هذه مصيبة». أول فتح بلا خادم كان يثبّت 19 إضافة ومستودعها وحده. يُسأل المحرك الأصلي نفسه، بعد مهلة يكفيه فيها
await journey('جهاز جديد: صفر إضافات وصفر مستودعات، ولا شيء يُثبَّت وحده', async () => {
  const page = await appPage(device, PKG, 60_000);
  await page.waitForTimeout(12_000);
  const seen = await page.evaluate(async () => {
    const engine = globalThis.Capacitor.Plugins.ExtensionEngine, { default: api } = await import('/lib/extension-engine.js'), { repos = [], installed = [] } = await engine.repos();
    return { repos: repos.length, installed: installed.map((x) => x.pkg), shown: (await api.sources()).map((x) => x.id) };
  });
  if (seen.repos || seen.installed.length || seen.shown.length) throw new Error(`جهاز جديد وفيه مصادر: ${JSON.stringify(seen)}`);
  return seen;
});

await journey('الرجوع من الشاشة الأولى: ضغطة واحدة لا تطرد المستخدم من التطبيق (13 ديسمبر)', async () => {
  const front = async () => (await device.shell('dumpsys activity activities')).toString().split('\n').filter((l) => /topResumedActivity|mResumedActivity/.test(l)).join(' ');
  await device.shell('input keyevent KEYCODE_BACK');
  await new Promise((r) => setTimeout(r, 900));
  const after = await front();
  if (!after.includes(PKG)) throw new Error('خرج التطبيق من أول ضغطة رجوع: ' + after.slice(0, 160));
  return { stayed: true };
});

await journey('الترحيب وخوادم فارغة (23 ديسمبر): البطاقات مرسومة وفي متناول الإبهام، والانضمام والإنشاء زران ظاهران بالاسم', async () => {
  const page = await appPage(device, PKG, 60_000);
  const cards = await page.evaluate(readButtons, '.vwel .vwel__card');
  const bad = (b) => !b.seen || !b.painted || b.height < 44;
  if (cards.length < 2 || cards.some(bad) || cards[0].top < cards[0].screen * 0.45) throw new Error('بطاقات الترحيب: ' + JSON.stringify(cards));
  await page.evaluate(mountEmptyServers);
  const choices = await page.evaluate(readButtons, '#serverStage .gate__choices button');
  await page.screenshot({ path: join(OUT, 'servers-empty.png') }).catch(() => {});
  await page.evaluate(closeServerStage);
  if (choices.map((b) => b.text).join() !== 'الانضمام لخادم,إنشاء خادم' || choices.some(bad)) throw new Error('خوادم فارغة: ' + JSON.stringify(choices));
  return { cards, choices };
});

await journey('جدار الترحيب (30 ديسمبر): ينتهي الدخول من الشعار، والأعمال مرسومة وتمشي فوق الكلام', async () => {
  const page = await appPage(device, PKG, 60_000);
  const out = await page.evaluate(readWelcomeWall);
  await page.screenshot({ path: join(OUT, 'welcome-wall.png') }).catch(() => {});
  if (out.made) throw new Error('صور العرض على جدار الدخول: ' + JSON.stringify(out));
  if (out.title !== 'مكتبتك الخاصة' || !out.face) throw new Error('عنوان الترحيب بخط المالك: ' + JSON.stringify(out));
  if (out.cover || out.art < 1 || (!out.moving && !out.reduced) || out.wide > 0 || out.line < out.screen * 0.15) throw new Error('جدار الترحيب: ' + JSON.stringify(out));
  return out;
});

await journey('اختر فانتاراك (30 ديسمبر): ثلاثة أسئلة على معاينة حية، كل ضغطة تنقل وتحفظ، ولا يبقى منه شيء', async () => {
  const page = await appPage(device, PKG, 60_000);
  const out = await page.evaluate(runChooser);
  const bad = out.steps.filter((s) => !s.image || !s.skip || s.options.some((b) => !b.seen || b.height < 44));
  if (!out.live || out.steps.length !== 3 || new Set(out.steps.map((s) => s.question)).size !== 3 || bad.length || out.left || out.saved.home !== 'cinematic' || out.saved.style?.anime !== 'screen') throw new Error('اختر فانتاراك: ' + JSON.stringify(out));
  return out;
});

await journey('الدخول من جهاز ثانٍ (30 ديسمبر): رقم الطلب ظاهر وهو رقم المالك، والوجه مرسوم وزره في متناول الإبهام، ولوحة رمزه بوجهه', async () => {
  const page = await appPage(device, PKG, 60_000);
  const out = await page.evaluate(runEntryFaces);
  await page.screenshot({ path: join(OUT, 'entry-faces.png') }).catch(() => {});
  await page.evaluate(closeServerStage);
  const lost = [];
  if (!out.number.seen || out.number.text !== out.number.owner) lost.push('رقم الطلب');
  if (!out.check.seen || out.check.disabled || out.check.text !== 'تحقق من الموافقة') lost.push('زر التحقق');
  if (!out.face.seen || !out.face.decoded || out.face.width < 120) lost.push('الوجه');
  if (!out.enter.seen || out.enter.bottom > out.screen) lost.push('زر المتابعة');
  if (!out.pinFace.seen || !out.pinKey.seen) lost.push('لوحة الرمز');
  if (lost.length) throw new Error(lost.join('، ') + ': ' + JSON.stringify(out));
  return out;
});

await journey('إدارة أعضاء الخادم (23 ديسمبر): عشرة أعضاء في ورقة تُمرَّر، والعضو يُفتح داخلها، والإيقاف بلمسة حقيقية يبدّل زره', async () => {
  const page = await appPage(device, PKG, 60_000);
  await page.evaluate(mountMembers);
  const dpr = await page.evaluate(() => devicePixelRatio);
  const tap = async (b) => {
    const x = await page.evaluate(() => innerWidth / 2);
    await device.shell(`input tap ${Math.round(x * dpr)} ${Math.round(((b.top + b.bottom) / 2) * dpr)}`);
    await new Promise((r) => setTimeout(r, 900));
  };
  const rows = await page.evaluate(readButtons, '#serverStage button.vs-row');
  await page.screenshot({ path: join(OUT, 'server-members.png') }).catch(() => {});
  if (rows.length !== 9 || !rows[0].seen || rows.some((r) => r.height < 44)) throw new Error('قائمة الأعضاء: ' + JSON.stringify(rows));
  await tap(rows[0]);
  const actions = await page.evaluate(readButtons, '#serverStage button.vs-row');
  await page.screenshot({ path: join(OUT, 'server-member.png') }).catch(() => {});
  const stop = actions.find((b) => b.text.startsWith('إيقاف الحساب'));
  if (actions.length !== 6 || !stop?.seen) throw new Error('إجراءات العضو: ' + JSON.stringify(actions));
  await tap(stop);
  const after = await page.evaluate(readButtons, '#serverStage button.vs-row');
  await page.evaluate(closeServerStage);
  if (!after.some((b) => b.text.startsWith('إرجاع الحساب') && b.seen)) throw new Error('بعد الإيقاف: ' + JSON.stringify(after));
  return { members: rows.length, actions: actions.map((b) => b.text) };
});

await journey('القارئ في WebView الحقيقي (13 ديسمبر): تمرير القارئ نفسه لا يخفي الأدوات ولا يبلع اللمسة، والرجوع يخرج ولو فشل حفظ الموضع', async () => {
  const page = await appPage(device, PKG, 60_000);
  await page.waitForFunction(() => document.readyState === 'complete', null, { timeout: 45_000 });
  const out = await page.evaluate(async ({ visibleSrc }) => {
    const visible = eval(visibleSrc);
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    const { openSmartReader } = await import('/v35/reader.js');
    // التطبيق الجديد على المحاكي واقف على شاشة الترحيب (بوابة تغطي كل شيء، z-index 900)، والقارئ
    // لا يُفتح من تحتها في الاستعمال الحقيقي: نخفيها مدة الرحلة ونرجعها.
    const gates = [...document.querySelectorAll('.vwel')];
    gates.forEach((n) => { n.style.display = 'none'; });
    const svg = 'data:image/svg+xml;utf8,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="800" height="2400"><rect width="800" height="2400" fill="#222"/></svg>');
    const engine = { pages: async () => Array.from({ length: 6 }, (_, i) => ({ url: 'p' + i })), pageImage: async () => ({ src: svg }) };
    const rows = [{ number: 1, sourceId: 'journey', label: 'J', chapter: { url: '/1', name: 'Chapter 1', chapter_number: 1 } }];
    const sync = { user: null, rows: () => [], enqueue: () => { throw new Error('التخزين ممتلئ'); } };
    let left = false;
    const reader = openSmartReader({ sync, engine, mount: (n) => document.body.append(n), exit: () => { left = true; } },
      { title: 'رحلة', seriesRef: 'ext:journey-reader', rows, row: rows[0], work: { id: 'journey-reader', _editions: [] } });
    const scroll = reader.root.querySelector('.rd-scroll');
    const shown = () => reader.root.classList.contains('rd--chrome');
    const tap = async () => {
      const at = { bubbles: true, pointerId: 7, isPrimary: true, pointerType: 'touch', clientX: innerWidth / 2, clientY: innerHeight / 2 };
      scroll.dispatchEvent(new PointerEvent('pointerdown', at));
      scroll.dispatchEvent(new PointerEvent('pointerup', at));
      await wait(500);
    };
    await wait(2500);
    if (shown()) await tap();
    await tap();
    const first = shown();
    scroll.scrollTop += 900; await wait(600);
    const keptOnOwnScroll = shown();
    await tap();
    scroll.scrollTop += 900; scroll.dispatchEvent(new Event('scroll'));
    await tap();
    const back = reader.root.querySelector('[data-act="exit"]');
    const shownAgain = shown();
    await wait(900); // حركة دخول الشريط على محاكي بطيء أطول من مهلة اللمسة
    const reachable = shownAgain && visible(back);
    let why = null; // ما الذي يغطي زر الرجوع أو أين صار، حين لا يُرى
    if (!reachable && back) {
      const r = back.getBoundingClientRect();
      const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      why = { rect: [r.x, r.y, r.width, r.height].map(Math.round), screen: [innerWidth, innerHeight], top: top ? `${top.tagName}.${top.className}#${top.id}` : null, root: reader.root.className, opacity: getComputedStyle(back.closest('.rd-top') ?? back).opacity };
    }
    back.click();
    await wait(200);
    reader.root.remove();
    gates.forEach((n) => { n.style.display = ''; });
    return { first, keptOnOwnScroll, shownAgain, reachable, left, why };
  }, { visibleSrc: VISIBLE_FN });
  if (!out.first || !out.keptOnOwnScroll || !out.reachable || !out.left) throw new Error('القارئ علق: ' + JSON.stringify(out));
  return out;
});

await journey('صفحة المساحة (13 ديسمبر): تقرأ المحرك الأصلي الحقيقي، ومجموعها وصفوفها ظاهرة، وصفحات الترجمة غير محددة، والضغطة الأولى لا تحذف', async () => {
  const page = await appPage(device, PKG, 60_000);
  await page.waitForFunction(() => document.readyState === 'complete', null, { timeout: 45_000 });
  const out = await page.evaluate(async ({ visibleSrc }) => {
    const visible = eval(visibleSrc);
    const { createStorageView, storagePlugin } = await import('/v35/storage-view.js');
    const report = await storagePlugin().report();
    const gates = [...document.querySelectorAll('.vwel')];
    gates.forEach((n) => { n.style.display = 'none'; });
    const host = document.createElement('div');
    host.className = 'v35';
    host.style.cssText = 'position:fixed;inset:0;z-index:850;overflow:auto;background:#000';
    document.body.append(host);
    const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };
    const view = createStorageView({ el, openSheet: () => {}, closeSheet: () => {}, toast: () => {} });
    await view.mount(host);
    const total = host.querySelector('.sp-total');
    const rows = [...host.querySelectorAll('.sp-row')];
    const cta = host.querySelector('.sp-cta');
    const before = cta?.textContent;
    if (cta && !cta.disabled) cta.click();
    const result = {
      totalShown: visible(total),
      big: host.querySelector('.sp-big')?.textContent,
      expected: (report.kinds ?? []).filter((k) => k.cache && k.deletable).map((k) => k.id),
      rows: rows.map((r) => r.dataset.kind),
      translatedChecked: host.querySelector('[data-kind="translatedPages"] .sp-check')?.checked ?? false,
      armed: Boolean(cta && !cta.disabled && cta.textContent !== before),
      disabled: cta?.disabled ?? null,
    };
    host.remove();
    gates.forEach((n) => { n.style.display = ''; });
    return result;
  }, { visibleSrc: VISIBLE_FN });
  if (!out.totalShown || !out.big || out.translatedChecked || JSON.stringify(out.rows) !== JSON.stringify(out.expected) || !(out.armed || out.disabled)) throw new Error('صفحة المساحة: ' + JSON.stringify(out));
  return out;
});

await journey('إيقاع الطلبات (13 ديسمبر): الحزمة تحمل الملف الجديد، وسؤال عدة شاشات عن الحضور طلب واحد، والنبض يبطؤ بلا لمس', async () => {
  const page = await appPage(device, PKG, 60_000);
  await page.waitForFunction(() => document.readyState === 'complete', null, { timeout: 45_000 });
  const out = await page.evaluate(async () => {
    const { createShortCache, pulseInterval } = await import('/lib/request-pace.js');
    const read = createShortCache({ ttlMs: 4000 });
    let requests = 0;
    const load = async () => (requests += 1);
    await Promise.all([read('me', load), read('me', load), read('me', load)]);
    return { requests, active: pulseInterval({ hot: false, idleMs: 0 }), idle: pulseInterval({ hot: false, idleMs: 600000 }) };
  });
  if (out.requests !== 1 || out.active !== 15000 || out.idle !== 60000) throw new Error('إيقاع الطلبات: ' + JSON.stringify(out));
  return out;
});

await journey('مفتاح التشغيل الموحّد: كل مفتاح بشكل «تفعيل الإضافة» داخل WebView الحقيقي', async () => {
  const page = await appPage(device, PKG, 30_000);
  const look = await page.evaluate(() => {
    const host = document.createElement('div'); host.className = 'v35'; document.body.append(host);
    const make = (checked) => { const i = document.createElement('input'); i.type = 'checkbox'; i.className = 'switch-input'; i.checked = checked; host.append(i); return i; };
    const on = make(true), off = make(false);
    const read = (i) => { const s = getComputedStyle(i), k = getComputedStyle(i, '::after'); return { w: i.offsetWidth, h: i.offsetHeight, bg: s.backgroundColor, knob: k.left }; };
    const out = { on: read(on), off: read(off) };
    host.remove();
    return out;
  });
  if (look.on.w !== 52 || look.on.h !== 32) throw new Error(`مقاس المفتاح ${look.on.w}×${look.on.h} لا 52×32`);
  if (look.on.knob !== '3px' || look.off.knob !== '23px') throw new Error(`موضع المقبض: مفعّل ${look.on.knob}، متوقف ${look.off.knob}`);
  if (look.on.bg === look.off.bg) throw new Error('المفعّل والمتوقف بلون واحد');
  return look;
});

await journey('إنشاء خادم: برهان المالك الذي يُرسل للخادم الجديد هو نفسه ما يدخل به التطبيق بعدها (معرّف خاص بالخادم واعتماده)', async () => {
  // بلاغ 5 ديسمبر 2026: المعالج كان يرسل الاعتماد المشترك القديم والتطبيق يدخل باعتماد الخادم: كل خادم جديد يحبس مالكه.
  // وقرار المالك (5 ديسمبر): خادم جديد على الجهاز يأخذ معرّفًا خاصًا به d-<uuid> لا معرّف أندرويد
  const page = await appPage(device, PKG, 30_000);
  await page.waitForFunction(() => document.readyState === 'complete', null, { timeout: 45_000 });
  const out = await page.evaluate(async () => {
    const sync = await import('/lib/sync.js');
    const serverId = 'journey-owner-proof';
    const key = `vantara.device.credential:${serverId}`;
    const idKey = `vantara.device.id:${serverId}`;
    const legacyBefore = localStorage.getItem('vantara.device.credential');
    const sharedIdBefore = localStorage.getItem('vantara.device.id');
    localStorage.removeItem(key);
    localStorage.removeItem(idKey);
    const sent = await sync.deviceProofForServer(serverId, 'https://journey-owner-proof.invalid');
    const later = await sync.deviceProofForServer(serverId, 'https://journey-owner-proof.invalid');
    const out = {
      deviceId: sent.deviceId,
      sameId: sent.deviceId === later.deviceId,
      sameCredential: sent.deviceCredential === later.deviceCredential,
      stored: localStorage.getItem(key) === sent.deviceCredential,
      storedId: localStorage.getItem(idKey) === sent.deviceId,
      legacyTouched: localStorage.getItem('vantara.device.credential') !== legacyBefore,
      sharedIdTouched: localStorage.getItem('vantara.device.id') !== sharedIdBefore,
    };
    localStorage.removeItem(key);
    localStorage.removeItem(idKey);
    return out;
  });
  if (!/^d-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(out.deviceId)) throw new Error(`خادم جديد لم يأخذ معرّفًا خاصًا به: ${out.deviceId.slice(0, 10)}…`);
  if (!out.sameId || !out.sameCredential || !out.stored || !out.storedId) throw new Error(`البرهان لا يطابق ما يدخل به التطبيق: ${JSON.stringify({ ...out, deviceId: undefined })}`);
  if (out.legacyTouched) throw new Error('إنشاء الخادم كتب الاعتماد المشترك القديم');
  if (out.sharedIdTouched) throw new Error('إنشاء الخادم غيّر المعرّف المشترك القديم');
  return { deviceIdKind: 'per-server' };
});

await journey('ترحيل: خادم انضم إليه الجوال بنسخة قديمة يبقى على معرّفه القديم واعتماده، فعضويته وثقة حساباته كما هي', async () => {
  const page = await appPage(device, PKG, 30_000);
  await page.waitForFunction(() => document.readyState === 'complete', null, { timeout: 45_000 });
  const out = await page.evaluate(async () => {
    const sync = await import('/lib/sync.js');
    const serverId = 'journey-old-build';
    const key = `vantara.device.credential:${serverId}`;
    const idKey = `vantara.device.id:${serverId}`;
    // ما تتركه النسخة القديمة: اعتماد خاص بالخادم، ولا معرّف مثبّت له (كانت ترسل المعرّف المشترك)
    const credential = `old-build-credential-${crypto.randomUUID()}`;
    localStorage.setItem(key, credential);
    localStorage.removeItem(idKey);
    const first = await sync.deviceProofForServer(serverId, 'https://journey-old-build.invalid');
    const again = await sync.deviceProofForServer(serverId, 'https://journey-old-build.invalid');
    const out = { deviceId: first.deviceId, keptCredential: first.deviceCredential === credential, sameId: first.deviceId === again.deviceId, pinned: localStorage.getItem(idKey) === first.deviceId };
    localStorage.removeItem(key);
    localStorage.removeItem(idKey);
    return out;
  });
  if (!/^android:[0-9a-f]{16}$/.test(out.deviceId)) throw new Error(`الخادم القديم فقد معرّف الجهاز الذي يعرفه: ${String(out.deviceId).slice(0, 10)}…`);
  if (!out.keptCredential || !out.sameId || !out.pinned) throw new Error(`الترحيل لم يحفظ ما يعرفه الخادم: ${JSON.stringify({ ...out, deviceId: undefined })}`);
  return { deviceIdKind: 'android (kept)' };
});

await journey('نظام الحركة في WebView الحقيقي: 20 تبديل قسم (كل خامس يُقاطَع في منتصفه)، والقسم المختار وحده ظاهر ومُلامس بعد كل حركة، ولا بقايا حركة، ولا حلقة إطارات في الخمول', async () => {
  // المحاكي يُشغَّل بـdisable-animations، وأندرويد ينقل ذلك إلى WebView كـ«تقليل الحركة» فتصير كل حركة فورية ولا يُختبر شيء.
  for (const k of ['animator_duration_scale', 'transition_animation_scale', 'window_animation_scale']) await device.shell(`settings put global ${k} 1`);
  await device.shell(`am force-stop ${PKG}`);
  await device.shell(`am start -W -n ${PKG}/com.vantara.app.MainActivity`);
  const page = await appPage(device, PKG, 60_000);
  await page.waitForFunction(() => document.readyState === 'complete', null, { timeout: 45_000 });
  // القشرة الحقيقية (mountV35) بمزامنة بديلة فوق WebView الحقيقي: الحركة والرسم والتركيب كلها لأندرويد
  step('الصفحة جاهزة');
  if (LAB_CSS[LAB]) await page.evaluate((css) => { const s = document.createElement('style'); s.textContent = css; document.head.append(s); }, LAB_CSS[LAB]);
  await boot(page, { section: 'manga' });
  await page.evaluate(PROBES);
  step('أقلع');
  if (await page.evaluate(() => matchMedia('(prefers-reduced-motion: reduce)').matches)) throw new Error('WebView يرى «تقليل الحركة»: الاختبار لن يقيس حركة');
  await new Promise((r) => setTimeout(r, 4000));
  step('هدأت الرئيسية');
  // تسجيل شاشة المحاكي الحقيقية (ما يراه المستخدم إطارًا بإطار) لتبديلات من الأعلى، ومن موضع تمرير، ومن صفحة فرعية
  const recording = LAB === 'norecord' ? null : device.shell('screenrecord --time-limit 28 --bit-rate 8000000 /sdcard/motion-switch.mp4').catch(() => null);
  await new Promise((r) => setTimeout(r, 800));
  const switchTo = async (n) => { await page.evaluate(() => document.getElementById('sectionSwitch').click()); await new Promise((r) => setTimeout(r, 700)); await page.evaluate((x) => document.querySelector(`#secOpt-${x}`)?.click(), n); await new Promise((r) => setTimeout(r, 2200)); };
  await switchTo('anime'); step('أنمي');
  await switchTo('cinema'); step('سينما');
  await page.evaluate(() => scrollTo({ top: 900, behavior: 'instant' })); await new Promise((r) => setTimeout(r, 900));
  await switchTo('manga'); step('مانجا');
  await page.evaluate(() => document.querySelector('#bottomNav [data-arg="library"]')?.click()); await new Promise((r) => setTimeout(r, 1500));
  await page.evaluate(() => scrollTo({ top: 400, behavior: 'instant' })); await new Promise((r) => setTimeout(r, 900));
  await switchTo('anime');
  step('قبل نهاية التسجيل');
  await recording;
  step('انتهى التسجيل');
  // الملف يُسحب بـadb في سير العمل بعد الرحلات (apk-journeys.yml): مشغّل Playwright لأندرويد لا يسحب ملفات
  await page.evaluate(() => document.querySelector('#bottomNav [data-arg="home"]')?.click());
  await new Promise((r) => setTimeout(r, 1500));
  const order = ['anime', 'cinema', 'manga'];
  const perMotion = [];
  for (let i = 0; i < 20; i += 1) {
    const to = order[i % 3];
    step(`تبديل ${i + 1} إلى ${to}`);
    const stop = await page.evaluateHandle(() => window.__frames());
    await page.evaluate(() => document.getElementById('sectionSwitch').click());
    await new Promise((r) => setTimeout(r, 450));
    if (i % 5 === 4) {
      await page.evaluate((n) => document.querySelector(`#secOpt-${n}`)?.click(), order[(i + 1) % 3]);
      await new Promise((r) => setTimeout(r, 150));
      await page.evaluate(() => document.getElementById('sectionSwitch').click());
      await new Promise((r) => setTimeout(r, 200));
    }
    await page.evaluate((n) => document.querySelector(`#secOpt-${n}`)?.click(), to);
    const r = await until(page, homeSettled, to, 5000);
    perMotion.push(stats(await page.evaluate((s) => s(), stop)));
    if (!r.ok) {
      await page.screenshot({ path: join(OUT, `motion-switch-${i + 1}.png`) }).catch(() => {});
      throw new Error(`التبديل ${i + 1} إلى ${to}: ${r.why}`);
    }
  }
  await page.screenshot({ path: join(OUT, 'motion-after-20-switches.png') });
  // قسم الإضافات (بلاغ المالك: لا يستجيب): يُفتح، وكل لمسة في الشاشة تصله لا الرئيسية النائمة خلفه، ثم الرجوع سليم
  // كما يفعل المستخدم: القائمة الجانبية ثم «الإضافات»
  await page.evaluate(() => document.querySelector('.page.active [data-act="openDrawer"], #home [data-act="openDrawer"]')?.click());
  await page.waitForFunction(() => [...document.querySelectorAll('.drawer-item')].some((x) => x.textContent.trim().startsWith('الإضافات')), null, { timeout: 8000 });
  await page.evaluate(() => [...document.querySelectorAll('.drawer-item')].find((x) => x.textContent.trim().startsWith('الإضافات')).click());
  const addons = await until(page, pageSettled, null, 8000);
  await page.screenshot({ path: join(OUT, 'motion-addons.png') }).catch(() => {});
  if (!addons.ok) throw new Error(`الإضافات: ${addons.why}`);
  await page.evaluate(() => document.querySelector('#bottomNav [data-arg="home"]')?.click());
  const home = await until(page, homeSettled, order[19 % 3], 6000);
  if (!home.ok) throw new Error(`الرجوع من الإضافات: ${home.why}`);
  // التحديد على زره في كل إطار أثناء فتح المبدّل وإغلاقه، ومع مقاطعة (أمر المالك: لا انزلاق متأخر ولا اختفاء ولا قفزة)
  const ind = await page.evaluate(async () => {
    const d = document.getElementById('bottomNav'); const el = d.querySelector(':scope > .dock-ind');
    const frames = []; let running = true; const t0 = performance.now();
    const tick = () => {
      const nav = d.querySelector('.nav.active');
      const shown = Number(getComputedStyle(el).opacity) * Number(getComputedStyle(el, '::before').opacity);
      if (nav && shown > 0.05) { const a = el.getBoundingClientRect(); const ic = (nav.querySelector('.icon') ?? nav).getBoundingClientRect(); const body = nav.closest('.cap-body'); frames.push({ x: a.left + a.width / 2, off: Math.abs(a.left + a.width / 2 - (ic.left + ic.width / 2)), t: Math.round(performance.now() - t0), shown: +shown.toFixed(2), ind: +(a.width / el.offsetWidth).toFixed(3), body: +(body.getBoundingClientRect().width / body.offsetWidth).toFixed(3), nav: getComputedStyle(nav).transform, bar: Math.round(d.getBoundingClientRect().width), page: nav.dataset.page, cls: d.className.replace(/^.*brand-dock/, ''), inline: el.style.transform, anims: [el, body, nav].map((n) => n.getAnimations().map((q) => `${q.playState}@${Math.round(q.currentTime ?? -1)}`).join('+') || '-').join(' ') }); }
      if (running) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    const sw = () => document.getElementById('sectionSwitch').click(); const close = () => document.getElementById('dockScrim').click();
    sw(); await wait(700); close(); await wait(1200);
    sw(); await wait(80); close(); await wait(60); sw(); await wait(300); close(); await wait(1400);
    running = false;
    let jump = 0; for (let i = 1; i < frames.length; i++) jump = Math.max(jump, Math.abs(frames[i].x - frames[i - 1].x));
    const worst = Math.max(0, ...frames.map((f) => f.off)); const at = frames.findIndex((f) => f.off === worst);
    return { frames: frames.length, worst, jump, around: worst > 2.5 ? frames.slice(Math.max(0, at - 2), at + 3) : [] };
  });
  if (ind.frames < 10) throw new Error(`التحديد ظهر في ${ind.frames} إطارات فقط أثناء المبدّل`);
  if (ind.worst > 2.5) throw new Error(`التحديد ابتعد ${ind.worst.toFixed(1)}px عن زره أثناء فتح المبدّل وإغلاقه: ${JSON.stringify(ind.around)}`);
  if (ind.jump > 60) throw new Error(`التحديد قفز ${ind.jump.toFixed(1)}px في إطار واحد`);
  // الخمول: لا حلقة rAF تبقي الخيط الرئيسي مستيقظًا
  await page.evaluate(() => { window.__raf = 0; const o = window.requestAnimationFrame.bind(window); window.requestAnimationFrame = (fn) => o((t) => { window.__raf += 1; fn(t); }); });
  const raf = await page.evaluate(async () => { await new Promise((r) => setTimeout(r, 3000)); return window.__raf; });
  if (raf > 6) throw new Error(`${raf} نداء rAF في 3 ثوانٍ من الخمول`);
  const maxes = perMotion.map((s) => s.max).sort((a, b) => a - b);
  return { switches: perMotion.length, longestFrameMedianMs: maxes[Math.floor(maxes.length / 2)], longestFrameWorstMs: maxes.at(-1), idleRafIn3s: raf, indicator: { frames: ind.frames, worstPx: +ind.worst.toFixed(1), jumpPx: +ind.jump.toFixed(1) }, pixels: { ...pixelNotes } };
});

await journey('الأداء في WebView الحقيقي (تشخيص 7 ديسمبر): لا هيكل غلاف ينبض ولا حركة بلا نهاية والشاشة ساكنة، وبانر المانجا لا يلفّ وحده', async () => {
  await device.shell(`am force-stop ${PKG}`);
  await device.shell(`am start -W -n ${PKG}/com.vantara.app.MainActivity`);
  const page = await appPage(device, PKG, 60_000);
  await page.waitForFunction(() => document.readyState === 'complete', null, { timeout: 45_000 });
  // كل حركة تعمل الآن على هيكل تحميل، أو بلا نهاية على أي شيء (عدا ما يقوده التمرير): لا شيء منها والشاشة ساكنة. كانت الموقوفة أيضًا
  // طبقة رسوم تجبر ما فوقها على طبقة: 80 من 118 في الرئيسية (31 ديسمبر 2026)
  const pulses = async () => page.evaluate(() => {
    const out = { onSkeleton: 0, endless: [], skeletons: document.querySelectorAll('.skeleton').length };
    for (const a of document.getAnimations()) {
      if (/Scroll|View/.test(a.timeline?.constructor?.name ?? '')) continue;
      const n = a.effect?.target, times = a.effect?.getComputedTiming?.().iterations;
      if (n?.closest?.('.eworld')) continue; // جدار الترحيب: boot يركّب الرئيسية فوقه بلا دخول. زواله بعد الدخول في tools/ui-qa/app-journeys.mjs
      if (n?.matches?.('.skeleton, .skeleton-line, .an-skel, .cn-skel')) out.onSkeleton += 1;
      if (times === Infinity && n?.checkVisibility?.()) out.endless.push(`${a.animationName ?? 'js'}@${String(n.className?.baseVal ?? n.className).slice(0, 40)}`);
    }
    return out;
  });
  const bySection = {};
  for (const section of ['anime', 'manga']) {
    await boot(page, { section });
    await new Promise((r) => setTimeout(r, 4000));
    await page.evaluate(() => scrollTo({ top: 1400, behavior: 'instant' }));
    await new Promise((r) => setTimeout(r, 1200));
    const p = await pulses();
    bySection[section] = p;
    if (p.onSkeleton || p.endless.length) throw new Error(`${section}: حركة والشاشة ساكنة: ${JSON.stringify(p)}`);
  }
  // بانر المانجا لا يلفّ وحده، خارج الشاشة ولا أمامها (قرار المالك، 30 ديسمبر: «اللف بس عبر الضغط»). كان يلفّ كل 5.2 ث
  const heroCopy = () => page.evaluate(() => document.querySelector('#heroCopy .hero-name')?.textContent ?? '');
  const hidden0 = await heroCopy();
  await new Promise((r) => setTimeout(r, 7000));
  if (hidden0 !== await heroCopy()) throw new Error('بانر المانجا لفّ وهو خارج الشاشة');
  await page.evaluate(() => scrollTo({ top: 0, behavior: 'instant' }));
  await new Promise((r) => setTimeout(r, 7000));
  if (hidden0 !== await heroCopy()) throw new Error('بانر المانجا لفّ وحده أمام المستخدم');
  const items = await page.evaluate(() => document.querySelectorAll('#heroTrack .mg-cover').length);
  await page.screenshot({ path: join(OUT, 'perf-hero-back.png') }).catch(() => {});
  return { pulses: bySection, heroCovers: items };
});

await journey('أغلفة آخر التحديثات على حساب خادم (8 ديسمبر): حدث مستعاد بلا غلاف ولا رابط يستعيد غلافه ونسخته من مصدره بعنوانه، ويُحفظ، ويظهر غلافه فعلًا (مفكوك، بحجم، وغير مغطّى)', async () => {
  await device.shell(`am force-stop ${PKG}`);
  await device.shell(`am start -W -n ${PKG}/com.vantara.app.MainActivity`);
  const page = await appPage(device, PKG, 60_000);
  await page.waitForFunction(() => document.readyState === 'complete', null, { timeout: 45_000 });
  const out = await page.evaluate(async ({ visibleSrc }) => {
    const visible = eval(visibleSrc);
    const { default: engine } = await import('/lib/extension-engine.js');
    const covers = await import('/v35/covers.js');
    const svg = 'data:image/svg+xml;utf8,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="200" height="300"><rect width="200" height="300" fill="#5b3a8f"/></svg>');
    const asked = [];
    engine.isAvailable = () => true;
    engine.sources = async () => [{ id: 'journey-source' }];
    engine.search = async (sourceId, query) => { asked.push(sourceId + '|' + query); return { mangas: [{ url: 'https://example.invalid/m/crown', title: query, thumbnailUrl: svg }] }; };
    const edition = await covers.backfillEdition({ work: 'ext:journey-crown', title: 'The Crown Prince Fiancée', sources: ['journey-source'] });
    const known = covers.knownCover('ext:journey-crown');
    const img = new Image();
    img.style.cssText = 'position:fixed;left:20px;top:20px;width:120px;height:180px;z-index:2147483647';
    img.src = known || '';
    document.body.append(img);
    await img.decode().catch(() => {});
    const seen = { editionUrl: edition?.manga?.url ?? null, cover: known, asked, decoded: img.complete && img.naturalWidth > 0, visible: visible(img) };
    img.remove();
    return seen;
  }, { visibleSrc: VISIBLE_FN });
  if (!out.editionUrl || out.asked.length !== 1 || !out.asked[0].startsWith('journey-source|')) throw new Error('لم تُستعد نسخة العمل من المصدر الصحيح: ' + JSON.stringify(out));
  if (!out.cover) throw new Error('لم يُحفظ غلاف العمل على الجهاز');
  if (!out.decoded || !out.visible) throw new Error('الغلاف المستعاد لا يظهر للمستخدم: ' + JSON.stringify(out));
  return out;
});

await journey('بنر الموحدة (23 ديسمبر): يمشي مع إصبع حقيقي ويقلب، والسحبة لا تفتح العمل ولو كان الجهاز متعثّرًا', async () => {
  // المحاكي يوقف الحركات فيصير WebView في «تقليل الحركة» ولا يُتتبَّع الإصبع: تُعاد كما في رحلة نظام الحركة
  for (const k of ['animator_duration_scale', 'transition_animation_scale', 'window_animation_scale']) await device.shell(`settings put global ${k} 1`);
  await device.shell(`am force-stop ${PKG}`);
  await device.shell(`am start -W -n ${PKG}/com.vantara.app.MainActivity`);
  const page = await appPage(device, PKG, 60_000);
  await page.waitForFunction(() => document.readyState === 'complete', null, { timeout: 45_000 });
  const at = await page.evaluate(mountBanner);
  const y = Math.round(at.y * at.dpr);
  const from = Math.round((at.x - 50) * at.dpr), to = Math.round((at.x + 70) * at.dpr);
  // لمس النظام نفسه (بلا سائق Playwright)، 120px. المحاكي البطيء قد يسلّم النزول والرفع بلا حركة بينهما، فلا يُرى
  // التتبع: يُعاد أبطأ حتى يُقاس. لكن كل سحبة، بحركة أو بدونها، يجب أن تقلب واحدًا ولا تفتح العمل.
  const swipes = [];
  for (const ms of [400, 900, 1600]) {
    await page.evaluate(quietPage);
    // البنر يلفّ وحده أثناء انتظار هدوء الجهاز: تُقاس السحبة من حيث وقف، كرحلة بنر المانجا
    await device.shell(`input swipe ${from} ${y} ${to} ${y} ${ms}`);
    await new Promise((r) => setTimeout(r, 1200));
    // الاستقرار: لا بقايا حركة على أي بطاقة. المحاكي البطيء يتأخر فيه، فيُنتظر ثلاث ثوانٍ ويُسجَّل زمنه؛ ما بقي بعدها بقايا فعلًا
    const lifted = Date.now();
    let seen = await page.evaluate(readBanner);
    while (seen.left && Date.now() - lifted < 3000) { await new Promise((r) => setTimeout(r, 100)); seen = await page.evaluate(readBanner); }
    seen.settledMs = 1200 + Date.now() - lifted;
    const before = seen.at;
    swipes.push({ ms, from: before, ...seen });
    if (seen.on !== (before + 1) % 3 || seen.opened || seen.left) throw new Error('بنر الموحدة: ' + JSON.stringify(swipes));
    if (seen.followed >= 20 && seen.peeked >= 0.2) break;
  }
  await page.screenshot({ path: join(OUT, 'design-banner.png') }).catch(() => {});
  await page.evaluate(closeBanner);
  const banner = swipes.at(-1);
  if (banner.followed < 20 || banner.peeked < 0.2) throw new Error('بنر الموحدة لا يتبع الإصبع: ' + JSON.stringify(swipes));
  return { swipes };
});

await journey('بنر المانجا (23 ديسمبر): على السحب نفسه: يمشي مع إصبع حقيقي ويقلب غلافًا، ولا يفتح العمل، واللمسة تفتحه', async () => {
  const page = await appPage(device, PKG, 60_000);
  const at = await page.evaluate(mountMangaBanner);
  const px = (v) => Math.round(v * at.dpr);
  const swipes = [];
  for (const ms of [400, 900, 1600]) {
    await page.evaluate(quietPage);
    const { on } = await page.evaluate(readMangaBanner);
    await device.shell(`input swipe ${px(at.x - 50)} ${px(at.y)} ${px(at.x + 70)} ${px(at.y)} ${ms}`);
    // المحاكي بعد إقلاعه مباشرة يتوقف ثواني: تُقاس بعد أن تستقر، ومن لا يستقر في 4 ثوانٍ عالق
    await new Promise((r) => setTimeout(r, 1200));
    let seen = await page.evaluate(readMangaBanner);
    for (let i = 0; seen.dragging && i < 14; i++) { await new Promise((r) => setTimeout(r, 200)); seen = await page.evaluate(readMangaBanner); }
    swipes.push({ ms, from: on, ...seen });
    if (seen.on === on || seen.middle !== seen.on || seen.opened || seen.dragging) throw new Error('بنر المانجا: ' + JSON.stringify(swipes));
    if (seen.followed >= 20) break;
  }
  // «لفّة بسيطة يشقح غلاف» (المالك، 2 يناير 2027): سحبة عادية أطول من خطوة الغلاف تقلب غلافًا واحدًا
  await page.evaluate(quietPage);
  const { on: was } = await page.evaluate(readMangaBanner);
  await device.shell(`input swipe ${px(at.x - 110)} ${px(at.y)} ${px(at.x + 120)} ${px(at.y)} 350`);
  let after = null; for (let i = 0; i < 20; i++) { await new Promise((r) => setTimeout(r, 300)); after = await page.evaluate(readMangaBanner); if (!after.dragging && after.on !== was) break; }
  if (after.on !== (was + 1) % 5) throw new Error(`سحبة 230 بكسل نقلت من ${was} إلى ${after.on}، لا إلى الذي يليه`);
  await page.screenshot({ path: join(OUT, 'design-manga-banner.png') }).catch(() => {});
  await device.shell(`input tap ${px(at.x)} ${px(at.y)}`);
  await new Promise((r) => setTimeout(r, 1200));
  const { opened } = await page.evaluate(readMangaBanner);
  await page.evaluate(closeMangaBanner);
  if (swipes.at(-1).followed < 20) throw new Error('بنر المانجا لا يتبع الإصبع: ' + JSON.stringify(swipes));
  // لا وميض: القديم لا يرجع بعد أن بدأ يخفت، والأزرار لا تخفت أبدًا
  if (swipes.some((s) => s.flash > 0.12 || s.buttons < 0.9)) throw new Error('بنر المانجا يومض: ' + JSON.stringify(swipes));
  if (opened !== 1) throw new Error(`لمسة الغلاف الأوسط فتحت ${opened} عملًا لا واحدًا`);
  return { swipes, opened };
});

await journey('اكتشف (30 ديسمبر): البنر يمشي مع إصبع حقيقي، وإن رجع إلى بدايته لا يومض العمل التالي، والسحبة الكاملة تقلب إلى الكتاب، ولا يبقى إلا طبقة واحدة', async () => {
  const page = await appPage(device, PKG, 60_000);
  const at = await page.evaluate(mountDiscover);
  const px = (v) => Math.round(v * at.dpr), y = px(at.y);
  const seen = {};
  const fail = (why) => { throw new Error(`${why}: ${JSON.stringify(seen)}`); };
  seen.start = await page.evaluate(readDiscover);
  if (seen.start.on !== 'cinema:1' || seen.start.shots !== 1 || !seen.start.drawn) fail('بنر اكتشف لم يُرسم');
  // يمشي بإصبعه ثم يعود إلى نقطته تمامًا ويفلت
  await page.evaluate(armDiscover);
  const path = [0, 12, 26, 42, 60, 42, 26, 12, 0].map((d) => px(at.x + d));
  await device.shell([`input motionevent DOWN ${path[0]} ${y}`, ...path.slice(1).map((x) => `input motionevent MOVE ${x} ${y}`), `input motionevent UP ${path[0]} ${y}`].join(' && '));
  await new Promise((r) => setTimeout(r, 1200));
  seen.back = await page.evaluate(readDiscover);
  if (seen.back.on !== 'cinema:1' || seen.back.others || seen.back.opened) fail('سحب رجع إلى بدايته أظهر عملًا آخر');
  // والإصبع ما زال عليه: الصورة على الشاشة نفسها، لا في الحساب وحده. كانت تنزل خلف خلفية البنر فتسودّ والشفافية المحسوبة 1 (1 يناير 2027)
  await device.shell(`input motionevent DOWN ${px(at.x)} ${y} && input motionevent MOVE ${px(at.x + 20)} ${y} && input motionevent MOVE ${px(at.x + 40)} ${y}`);
  seen.lit = await page.evaluate(async (png) => { const bmp = await createImageBitmap(await (await fetch(`data:image/png;base64,${png}`)).blob()), c = new OffscreenCanvas(40, 20), g = c.getContext('2d'); g.drawImage(bmp, bmp.width * 0.2, bmp.height * 0.25, bmp.width * 0.6, bmp.height * 0.12, 0, 0, 40, 20); const d = g.getImageData(0, 0, 40, 20).data; let sum = 0; for (let i = 0; i < d.length; i += 4) sum += Math.max(d[i], d[i + 1], d[i + 2]); return Math.round(sum / 800); }, (await device.screenshot()).toString('base64'));
  await device.shell(`input motionevent MOVE ${px(at.x)} ${y} && input motionevent UP ${px(at.x)} ${y}`); await new Promise((r) => setTimeout(r, 900));
  if (seen.lit < 25) fail('صورة البنر اختفت من الشاشة والإصبع يسحبها');
  // سحبة كاملة: يقلب إلى كتاب المانجا، ولا تبقى طبقة ولا كلام زائد. ثلاث طبقات على الأكثر في الذاكرة: العمل وجاراه (المالك: قطع
  // سوداء من نفاد ذاكرة الرسوم، 31 ديسمبر 2026)
  await page.evaluate(armDiscover);
  await device.shell(`input swipe ${px(at.x - 60)} ${y} ${px(at.x + 110)} ${y} 500`);
  await new Promise((r) => setTimeout(r, 1600));
  seen.next = await page.evaluate(readDiscover);
  await page.screenshot({ path: join(OUT, 'discover-book.png') }).catch(() => {});
  if (seen.next.on !== 'manga:2' || !seen.next.book || !seen.next.drawn || seen.next.width > 80) fail('السحبة لم تقلب إلى الكتاب');
  if (!seen.next.others || seen.next.moved < 0.05) fail('التحوّل لم يُرَ: بدّل بلا حركة');
  if (seen.next.shots !== 1 || seen.next.texts !== 1 || !seen.next.rest || seen.next.opened) fail('بقي أثر بعد الحركة');
  if (seen.next.layers > 3) fail('طبقات أكثر من العمل وجاريه');
  if (seen.start.phone && (seen.start.film || seen.next.film)) fail('صور شريط الكمبيوتر حُمّلت على الجوال');
  if (seen.start.label !== 'شاهد' || seen.next.label !== 'اقرأ') fail('زر العمل غير ظاهر أو لا يطابق الصورة');
  // قلبتان قبل نهاية الحركة الأولى. يجب أن يطابق آخر اختيار الصورة والاسم والزر معًا.
  await page.evaluate(() => {
    const host = document.querySelector('#discoverStage .dw-scene');
    host.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft' }));
    host.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight' }));
  });
  await new Promise((r) => setTimeout(r, 1000));
  seen.interrupted = await page.evaluate(readDiscover);
  const last = seen.interrupted;
  if (!last.rest || last.on !== 'manga:2' || !last.book || !last.drawn || last.label !== 'اقرأ' || last.shots !== 1 || last.texts !== 1 || last.layers > 3) fail('بعد المقاطعة بقيت صورة أو أزرار عمل آخر');
  // قلبة ثم رجوع قبل أن تهدأ: صورة السابق لا تظهر كاملة لحظة ثم تخفت (مقطع المالك، 1 يناير 2027)
  seen.quick = await page.evaluate(quickReturn, [180, 260, 340]);
  if (seen.quick.runs.some((r) => r.jump > 0.3) || seen.quick.left !== 1) fail('قلبة ورجوع سريع: صورة عمل آخر ومضت');
  await page.evaluate(closeDiscover);
  return seen;
});

// المالك، 2 يناير 2027: «إنجليزي فقط… مابي عمل وسخ نهائي أبدًا». المحرك والبوابة كما هما في هذا الـWebView، وخمسة أعمال وسخة أو لها عربي
// يرفض كل واحد منها باب مختلف. ما يُقاس: ما يراه على الشاشة، لا ما حكم به الكود
await journey('إنجليزي فقط: النظيف الذي لا عربي له وحده يظهر، و«اقرأ» و«مكتبتي» والأنواع وباب «اكتشف» تعمل', async () => {
  const page = await appPage(device, PKG, 60_000); // مسرح قائم بنفسه: لا يحتاج حسابًا ولا رحلة قبله
  const clean = ['Ash of the Ninth', 'Two-Faced Witch', 'Tidekeeper', 'Raven Mark', 'The Last Threshold'], seen = {};
  const fail = (why) => { throw new Error(`${why}: ${JSON.stringify(seen)}`); }, wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const at = await page.evaluate(mountEnglish), look = () => page.evaluate(readEnglish), px = (v) => Math.round(v * at.dpr);
  const tap = async (p) => { await device.shell(`input tap ${px(p.x)} ${px(p.y + at.inset)}`); await wait(700); };
  const until = async (ok, ms) => { const end = Date.now() + ms; let v = await look(); const over = new Set(); while (Date.now() < end) { for (const t of v.titles) over.add(t); if (ok(v)) break; await wait(250); v = await look(); } seen.ever = [...over]; return v; };
  try {
    seen.list = await until((v) => v.titles.length >= 5 && v.heroDrawn, 45_000);
    if (seen.ever.some((t) => !clean.includes(t))) fail('ظهر عمل وسخ أو له عربي');
    if (!/إنجليزي فقط/.test(seen.list.doorAtStart ?? '')) fail('الباب مخفي حتى تكتمل الأعمال: «حدثت ومالقيت انجليزي فقط»');
    if (seen.list.titles.length !== 5 || !seen.list.heroDrawn || seen.list.hero !== clean[0] || !/75 فصلًا، مستمر/.test(seen.list.facts ?? '')) fail('القائمة النظيفة ناقصة أو بطلها بلا صورته');
    await page.screenshot({ path: join(OUT, 'english-only.png') }).catch(() => {});
    if (!seen.list.go || !seen.list.save) fail('أزرار البطل مغطاة');
    await tap(seen.list.save); seen.saved = await look(); if (seen.saved.saved !== 'true') fail('«مكتبتي» لم تُحفظ');
    await tap(seen.saved.go); seen.read = (await look()).read; if (seen.read !== clean[0]) fail('«اقرأ» لم يبدأ العمل');
    // الشبكة تحت البطل: تُرى حين ينزل إليها، وأغلفتها تُحمَّل معه
    const size = await page.evaluate(() => ({ w: innerWidth, h: innerHeight }));
    for (let i = 0; i < 4 && (seen.grid?.covers ?? 0) < 4; i += 1) { await device.shell(`input swipe ${px(size.w / 2)} ${px(size.h * 0.8)} ${px(size.w / 2)} ${px(size.h * 0.35)} 400`); await wait(1200); seen.grid = await look(); }
    if (seen.grid.covers !== 4) fail('أغلفة الشبكة لا تُرى');
    await page.evaluate(() => window.__english.card()); await wait(900);
    seen.door = (await look()).door; if (!seen.door || seen.door.pictures !== 2 || !/إنجليزي فقط/.test(seen.door.words)) fail('باب «اكتشف» لم يُرسم');
    await page.screenshot({ path: join(OUT, 'english-door.png') }).catch(() => {});
  } finally { await page.evaluate(closeEnglish).catch(() => {}); }
  return seen;
});

// بلاغ المالك من جواله (1 يناير 2027): «أول ما أضغط الشاشة وألف تبدي الصورة اللي يسار ثم ترجع الصورة اللي أنا فيها». الشفافية
// المحسوبة سليمة في كروميوم، فالدليل ما رسمته الشاشة نفسها: يُسجَّل فيديو، وtools/ui-qa/watch-swipe.py يقرؤه. تشخيص: تعمل حين تُطلب
if (ONLY?.test('تسجيل سحب البنر')) await journey('تسجيل سحب البنر: ما ترسمه الشاشة من أول لمسة', async () => {
  const page = await appPage(device, PKG, 60_000);
  const at = await page.evaluate(mountDiscover), px = (v) => Math.round(v * at.dpr), y = px(at.y);
  const pause = (ms) => new Promise((r) => setTimeout(r, ms));
  const marks = [], t0 = Date.now();
  const film = device.shell('screenrecord --time-limit 75 --bit-rate 16000000 /sdcard/motion-switch.mp4').catch(() => null);
  await pause(1500);
  const sweep = async (name, from, to, ms) => { marks.push([name, Date.now() - t0, (await page.evaluate(readDiscover)).on]); await device.shell(`input swipe ${px(at.x + from)} ${y} ${px(at.x + to)} ${y} ${ms}`); marks.push([`${name}:رُفع`, Date.now() - t0]); };
  await sweep('يسارًا ببطء', 120, -60, 900); await pause(1600);
  await sweep('يسارًا سريعة', 120, -60, 160); await pause(1600);
  await sweep('يمينًا ببطء', -60, 120, 900); await pause(1600);
  await sweep('يمينًا سريعة', -60, 120, 160); await pause(120);
  await sweep('يمينًا فوق حركة', -60, 120, 300); await pause(1600);
  await sweep('يسارًا ولا يكفي', 60, 34, 400); await pause(1600);
  const web = await page.evaluate(() => navigator.userAgent.match(/Chrome\/[\d.]+/)?.[0]);
  await page.evaluate(closeDiscover);
  // والرئيسيات الثلاث كما هي، بأعمال الشبكة
  for (const section of ['anime', 'cinema', 'manga']) {
    await boot(page, { section }).catch((e) => marks.push([`${section}: ${e.message}`.slice(0, 80)])); await pause(6500);
    for (const [name, from, to, ms] of [['يسارًا', 120, -60, 700], ['يمينًا', -60, 120, 700], ['يمينًا سريعة', -60, 120, 160]]) {
      marks.push([`${section} ${name}`, Date.now() - t0]); await device.shell(`input swipe ${px(at.x + from)} ${y} ${px(at.x + to)} ${y} ${ms}`); await pause(1300);
    }
  }
  await device.shell('pkill -INT screenrecord').catch(() => {});
  await film;
  return { web, marks };
});

await journey('لغة التصميم (31 ديسمبر): لا بنفسجي في الأقسام الثلاثة، و«أسود صافٍ» مطفأً أو مشغّلًا سطح واحد', async () => {
  const page = await appPage(device, PKG, 60_000);
  const was = await page.evaluate(setBlack, true); const out = {};
  try {
    for (const on of [true, false]) {
      await page.evaluate(setBlack, on);
      for (const section of ['manga', 'anime', 'cinema']) {
        await boot(page, { section });
        await new Promise((r) => setTimeout(r, 1500));
        const seen = out[`${section}-${on ? 'أسود' : 'داكن'}`] = await page.evaluate(readLook);
        if (section === 'manga') await page.screenshot({ path: join(OUT, `look-${on ? 'black' : 'dark'}.png`) }).catch(() => {});
        if (seen.seen < 20) throw new Error('الشاشة فارغة: ' + JSON.stringify(seen));
        if (seen.icons < 5 || seen.blank.length) throw new Error(`رموز فارغة في ${section}: ${JSON.stringify([seen.icons, seen.blank])}`);
        if (seen.purple.length) throw new Error(`بنفسجي في ${section}: ${seen.purple.join(' ؛ ')}`);
        if (seen.black !== (on ? 'on' : 'off') || seen.surfaces.length !== 1 || seen.page !== (on ? 'rgb(0, 0, 0)' : 'rgb(16, 16, 16)')) throw new Error(`أكثر من سطح في ${section}: ${JSON.stringify(seen)}`);
      }
    }
  } finally { await page.evaluate(setBlack, was).catch(() => {}); }
  return Object.fromEntries(Object.entries(out).map(([k, v]) => [k, `${v.seen} عنصرًا، ${v.surfaces[0]}`]));
});

await journey('آخر القصة (31 ديسمبر): أسطر كاملة بلا نقاط خارج الهامش، و«المزيد» حين يفيض النص فقط، ويفتحها كاملة', async () => {
  const page = await appPage(device, PKG, 60_000);
  await page.waitForFunction(() => document.readyState === 'complete', null, { timeout: 45_000 });
  const stories = await page.evaluate(foldStories);
  for (const s of stories) {
    const long = s.kind !== 'short';
    if (Math.abs(s.lines - Math.round(s.lines)) > 0.06 || s.lines < (long ? 3 : 1) || s.wide || s.clamp !== 'none' || s.faded !== long || s.more !== long || (long && !s.open)) throw new Error('آخر القصة: ' + JSON.stringify(s));
  }
  return { stories };
});

await journey('صورة قُطعت شبكتها (31 ديسمبر): تظهر وحدها حين تعود، وصف الفصل المنتظر بشكله', async () => {
  const page = await appPage(device, PKG, 60_000);
  const seen = await page.evaluate(healPictures);
  if (!seen.during.there || seen.during.seen || !seen.seen || seen.asked !== 2 || seen.line < 100 || seen.row < 60) throw new Error('الصورة لم تتعافَ: ' + JSON.stringify(seen));
  return seen;
});
await journey('الصفوف البعيدة (31 ديسمبر): نائمة خارج الشاشة، وتظهر بأغلفتها حين تصلها، وموضعك لا يتحرك بعد الرجوع إليه', async () => {
  const out = {};
  for (const section of ['anime', 'cinema']) {
    await device.shell(`am force-stop ${PKG}`);
    await device.shell(`am start -W -n ${PKG}/com.vantara.app.MainActivity`);
    const page = await appPage(device, PKG, 60_000);
    await boot(page, { section, demo: true });
    await page.waitForFunction((s) => document.querySelectorAll(`#${s}Home section img`).length > 12, section, { timeout: 45_000 });
    await new Promise((r) => setTimeout(r, 1500));
    const seen = out[section] = await page.evaluate(farRows, { section, visibleSrc: VISIBLE_FN });
    await page.screenshot({ path: join(OUT, `far-rows-${section}.png`) }).catch(() => {});
    if (seen.mode !== 'auto' || !seen.woke || !seen.seen || !seen.asleep || Math.abs(seen.y) > 2 || Math.abs(seen.moved) > 2) throw new Error('الصفوف البعيدة: ' + JSON.stringify(out));
  }
  return out;
});
await journey('البحث (31 ديسمبر): يفتح على القسم الذي أنت فيه، وفيه عشرة أعمال وأبواب قبل أن تكتب، ولو كان التخزين ممتلئًا والمصدر لا يرد', async () => {
  const page = await appPage(device, PKG, 60_000);
  const out = {};
  for (const section of ['manga', 'anime']) {
    await boot(page, { section });
    out[section] = await page.evaluate(searchOnSection);
    await page.screenshot({ path: join(OUT, `search-${section}.png`) }).catch(() => {});
    const s = out[section];
    if (s.on !== { manga: 'مانجا', anime: 'أنمي' }[section] || s.ten < 8 || s.kinds.join() !== section || s.blocked || s.doors < 6 || !s.field) throw new Error('البحث: ' + JSON.stringify(out));
    const slip = await page.evaluate(slippingRows); // «أقدر أسحب الغلاف وأطلعه فوق» (المالك، 2 يناير 2027)
    if (slip.length) throw new Error(`صف يُسحب جانبًا وينزلق تحت الإصبع طولًا: ${slip.join('، ')}`);
  }
  return out;
});
await journey('العودة إلى حسابك (31 ديسمبر): زر «ارجع إلى» فوق الترحيب تصل إليه اللمسة الحقيقية', async () => {
  const page = await appPage(device, PKG, 60_000);
  const at = await page.evaluate(mountReturn);
  await page.screenshot({ path: join(OUT, 'welcome-return.png') }).catch(() => {});
  if (!at.mine || at.height < 44) throw new Error('زر الرجوع إلى الحساب مغطى: ' + JSON.stringify(at));
  await device.shell(`input tap ${Math.round(at.x * at.dpr)} ${Math.round(at.y * at.dpr)}`);
  await new Promise((r) => setTimeout(r, 900));
  const pressed = await page.evaluate(() => { const n = window.__returned; document.querySelector('#returnStage')?.remove(); delete window.__returned; return n; });
  if (pressed !== 1) throw new Error(`اللمسة لم تصل الزر: ${pressed}`);
  return at;
});
await journey('البحث بلا إنترنت (30 ديسمبر): يقول «تعذّر البحث» والكلمة باقية وزر الإعادة يُلمس، لا «لا نتائج»', async () => {
  const page = await appPage(device, PKG, 60_000);
  await boot(page, { section: 'manga' });
  await new Promise((r) => setTimeout(r, 1500));
  const seen = await page.evaluate(searchWithoutNet);
  await page.screenshot({ path: join(OUT, 'search-offline.png') }).catch(() => {});
  if (!/تعذّر البحث/.test(seen.text ?? '') || /لا نتائج|لا يوجد عمل/.test(seen.text ?? '') || seen.kept !== 'solo leveling' || !seen.retry || seen.height < 44) throw new Error('البحث بلا إنترنت: ' + JSON.stringify(seen));
  return seen;
});

await journey('بنر الرئيسية (30 ديسمبر): السينمائي يملأ الشاشة، ويغوص بعمق مع إصبع حقيقي ويعود، والمانجا لا يلف وحده، وترويسة السينما كأخواتها وزرها يُلمس فوق البنر', async () => {
  const page = await appPage(device, PKG, 60_000);
  await page.evaluate(() => document.getElementById('designStage')?.remove()); // رحلة سقطت قبل أن تُغلق مسرحها
  await boot(page, { section: 'cinema' });
  await page.waitForFunction(() => document.querySelector('.cn-bill.is-cover .cn-bill-img.loaded'), null, { timeout: 45_000 });
  await new Promise((r) => setTimeout(r, 1500));
  const read = () => page.evaluate(readHome), px = (v, at) => Math.round(v * at.dpr);
  const top = await read();
  const seen = { top };
  const fail = (why) => { throw new Error(`${why}: ${JSON.stringify(seen)}`); };
  if (top.style !== 'cinematic' || top.hero < top.height * 0.5) fail('البنر السينمائي لا يملأ أغلب الشاشة');
  if (top.acts.left < 8 || top.acts.right > top.width - 8) fail('أزرار البنر تلامس طرف الشاشة');
  await page.screenshot({ path: join(OUT, 'home-cinema.png') }).catch(() => {});
  // إصبع حقيقي يصعد ببطء: المشهد يميل ويخفت، والأزرار تغيب
  // محاكٍ متعثر يبتلع بعض السحبة (55 من 185، مرة من أربع، 31 ديسمبر 2026): تُعاد مرة وتُكتب في النتيجة، وشروط المشهد كما هي
  let down;
  for (seen.swipes = 1; seen.swipes <= 2; seen.swipes += 1) {
    await device.shell(`input swipe ${px(top.width / 2, top)} ${px(top.height * 0.75, top)} ${px(top.width / 2, top)} ${px(top.height * 0.45, top)} 900`);
    await new Promise((r) => setTimeout(r, 900));
    down = seen.down = await read();
    if (down.scrollY >= 80) break;
  }
  await page.screenshot({ path: join(OUT, 'home-cinema-down.png') }).catch(() => {});
  if (down.scrollY < 80) fail('الصفحة لم تنزل');
  if (down.scene.transform === top.scene.transform || down.scene.opacity >= 1 || down.front.opacity >= 1) fail('لا عمق مع النزول');
  await page.evaluate(() => scrollTo({ top: 0, behavior: 'instant' }));
  await new Promise((r) => setTimeout(r, 500));
  const back = seen.back = await read();
  if (back.scene.opacity < 0.99 || back.front.opacity < 0.99) fail('البنر لم يعد كما كان');
  // الترويسة كالأقسام الأخرى: بلا خلفية ولا دائرة، وزرها يستقبل لمسة حقيقية فوق صورة البنر المتحركة
  const clear = (c) => /rgba?\(0, 0, 0, 0\)|transparent/.test(c);
  if (!clear(back.header.background) || !clear(back.header.button) || !back.menu.reachable) fail('ترويسة السينما مختلفة أو مغطّاة');
  const drawerOpen = () => page.evaluate(() => { const d = document.querySelector('.drawer'); const r = d?.getBoundingClientRect(); return Boolean(d && r.width > 100 && r.right > 0 && r.left < innerWidth - 50 && getComputedStyle(d).visibility !== 'hidden'); });
  if (await drawerOpen()) fail('القائمة مفتوحة قبل اللمس');
  // إحداثيات اللمس للشاشة كلها، والصفحة تبدأ تحت شريط الحالة
  await device.shell(`input tap ${px(back.menu.x, back)} ${px(back.menu.y + back.inset, back)}`);
  await new Promise((r) => setTimeout(r, 1200));
  seen.drawer = await drawerOpen();
  if (!seen.drawer) fail('لمسة زر القائمة فوق البنر لم تفتحها');
  // المانجا: لا تلف وحدها
  await boot(page, { section: 'manga' });
  await page.waitForFunction(() => document.querySelector('.mg-copy .hero-name'), null, { timeout: 45_000 });
  await new Promise((r) => setTimeout(r, 1500));
  const first = (seen.manga = await read()).title;
  await new Promise((r) => setTimeout(r, 7000));
  const later = (await read()).title;
  await page.screenshot({ path: join(OUT, 'home-manga.png') }).catch(() => {});
  if (!first || first !== later) fail(`المانجا لفّت وحدها: ${first} ثم ${later}`);
  return { hero: top.hero, height: top.height, down: down.scene, drawer: seen.drawer, manga: first };
});

await journey('بانل التحديث (30 ديسمبر): وش الجديد وزر تحديث وإلغاء، والتنزيل بنسبته وسرعته وباقيه، وزر الرجوع يخفيه ثم يغلقه بلا خروج', async () => {
  const page = await appPage(device, PKG, 60_000);
  await page.evaluate(mountUpdate);
  const steps = {};
  const fail = (why) => { throw new Error(`${why}: ${JSON.stringify(steps)}`); };
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const back = async () => { await device.shell('input keyevent KEYCODE_BACK'); await wait(800); return page.evaluate(readUpdate); };
  const offer = steps.offer = await page.evaluate(readUpdate);
  await page.screenshot({ path: join(OUT, 'update-offer.png') }).catch(() => {});
  if (!offer.open || offer.notes !== 3 || !offer.goSeen || !offer.laterSeen || offer.go.height < 44 || offer.later.height < 44 || offer.later.bottom > offer.height) fail('العرض ناقص أو خارج الشاشة');
  if (offer.started || offer.laterText !== 'إلغاء') fail('بدأ التنزيل بلا ضغطة أو لا إلغاء');
  await device.shell(`input tap ${Math.round(offer.go.x * offer.dpr)} ${Math.round((offer.go.y + offer.inset) * offer.dpr)}`);
  await wait(700);
  if ((await page.evaluate(readUpdate)).started !== 1) fail('الضغطة لم تبدأ التنزيل مرة واحدة');
  await page.evaluate(downloadHalf);
  const half = steps.half = await page.evaluate(readUpdate);
  await page.screenshot({ path: join(OUT, 'update-download.png') }).catch(() => {});
  if (half.label !== '50٪' || half.stats[0] !== '30 من 60 ميجا' || !/ميجا\/ث$/.test(half.stats[1] ?? '') || !/^باقي/.test(half.stats[2] ?? '')) fail('النسبة أو الحجم أو السرعة أو الباقي غير ظاهر');
  const hidden = steps.hidden = await back();
  if (hidden.open || hidden.postponed) fail('الرجوع أثناء التنزيل لم يخفِ البانل أو أجّل التحديث');
  await page.evaluate(failDownload);
  await wait(700);
  const failed = steps.failed = await page.evaluate(readUpdate);
  if (!failed.open || failed.say !== 'انقطع النت' || !failed.goSeen) fail('الفشل لم يرجع البانل بسببه وزر المحاولة');
  const closed = steps.closed = await back();
  if (closed.open || closed.postponed !== 1) fail('الرجوع لم يغلق البانل');
  const front = (await device.shell('dumpsys activity activities')).toString().split('\n').filter((l) => /topResumedActivity|mResumedActivity/.test(l)).join(' ');
  if (!front.includes(PKG)) fail('الرجوع أخرج المستخدم من التطبيق');
  return steps;
});

await journey('الأصدقاء (30 ديسمبر): المجلس يُفتح بلمسة حقيقية على آخر رسالة، ولوحة مفاتيح الجهاز لا تغطي الكتابة ولا آخر رسالة، والرسالة تُرسل مرة', async () => {
  const page = await appPage(device, PKG, 60_000);
  await page.evaluate(mountFriends);
  const steps = {};
  const fail = (why) => { throw new Error(`${why}: ${JSON.stringify(steps)}`); };
  const tap = async (at, v) => { await device.shell(`input tap ${Math.round(at.x * v.dpr)} ${Math.round((at.y + v.inset) * v.dpr)}`); await new Promise((r) => setTimeout(r, 1500)); };
  const list = steps.list = await page.evaluate(readFriends);
  await page.screenshot({ path: join(OUT, 'friends-list.png') }).catch(() => {});
  if (!list.rowSeen || !list.now || list.wide) fail('قائمة المحادثات غير ظاهرة أو أعرض من الشاشة');
  await tap(list.row, list);
  const open = steps.open = await page.evaluate(readFriends);
  await page.screenshot({ path: join(OUT, 'friends-thread.png') }).catch(() => {});
  if (!open.open || !open.lastSeen || !open.fieldSeen) fail('المحادثة لم تُفتح على آخر رسالة وخانة الكتابة');
  await tap(open.field, open);
  await device.shell('input text hello');
  await new Promise((r) => setTimeout(r, 1200));
  const typed = steps.typed = await page.evaluate(readFriends);
  await page.screenshot({ path: join(OUT, 'friends-typing.png') }).catch(() => {});
  if (!/hello/.test(typed.value ?? '')) fail('الكتابة لم تصل الخانة');
  if (!typed.fieldSeen || typed.field.bottom > typed.height + 1 || !typed.lastSeen) fail('لوحة المفاتيح تغطي الكتابة أو آخر رسالة');
  await tap(typed.send, { ...typed, inset: open.inset });
  const sent = steps.sent = await page.evaluate(readFriends);
  if (sent.sent !== 1 || sent.value) fail('الرسالة لم تُرسل مرة واحدة أو بقيت في الخانة');
  await device.shell('input keyevent 4'); // تغلق لوحة المفاتيح وحدها
  await new Promise((r) => setTimeout(r, 600));
  const long = steps.long = await page.evaluate(openLongGroup);
  if (long.openMs > 1500 || long.items > 80) fail('المجموعة الطويلة تتأخر في الفتح أو تُرسم كلها');
  if (!long.asleep || !long.same || !long.seen || long.moved > 4) fail('الرجوع لم يعد إلى المحادثة نفسها في مكانها');
  await page.evaluate(closeFriends);
  return steps;
});

await journey('الرئيسية تحت البنر (30 ديسمبر): أزرار القشرة بخط فانتارا، والسطر الثاني يلي الاسم بلا فراغ، وبطاقة «تابع القراءة» على الجوال بلا زر مضاف، ولا نافذة «أكبر تحديث»', async () => {
  const page = await appPage(device, PKG, 60_000);
  await boot(page, { section: 'manga' });
  await new Promise((r) => setTimeout(r, 2500)); // كانت النافذة تظهر بعد 1.2 ث من الدخول
  const seen = await page.evaluate(readHomeRows);
  await page.screenshot({ path: join(OUT, 'home-rows.png') }).catch(() => {});
  await page.evaluate(() => document.getElementById('designStage')?.remove());
  if (seen.celebration) throw new Error('نافذة «أكبر تحديث» ظهرت');
  if (seen.wrongFont.length) throw new Error('أزرار بخط غير خط فانتارا: ' + JSON.stringify(seen.wrongFont));
  if (seen.gap < 0 || seen.gap > 6) throw new Error('فراغ بين الاسم والسطر الثاني: ' + JSON.stringify(seen));
  if (seen.book) throw new Error('زر الكمبيوتر ظهر على بطاقة الجوال: ' + JSON.stringify(seen));
  return seen;
});

await journey('«اللحظة» (30 ديسمبر): مقطع من صديق يتجهز قبل الضغط، ويعمل في مكان بطاقته بلمسة واحدة، ويكبر إلى المشغّل من موضعه ويرجع إليها، وبلا مصدر تقول ذلك', async () => {
  const page = await appPage(device, PKG, 60_000);
  const sha = process.env.GITHUB_SHA ?? 'main';
  const video = `https://raw.githubusercontent.com/${process.env.GITHUB_REPOSITORY ?? 'vu1a/VANTARA'}/${sha}/android/app/src/androidTest/assets/addon-torrent-proof.mp4`;
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const steps = {};
  const fail = (why) => { throw new Error(`${why}: ${JSON.stringify(steps).slice(0, 1500)}`); };
  const read = () => page.evaluate(readMoment);
  const until = async (test, ms, why) => { const end = Date.now() + ms; let v; while (Date.now() < end) { v = await read(); if (test(v)) return v; await wait(120); } steps.last = v; fail(why); };
  const tap = (v, x, y) => device.shell(`input tap ${Math.round(x * v.dpr)} ${Math.round((y + v.inset) * v.dpr)}`);
  const middle = (v) => [v.stage.x + v.stage.width / 2, v.stage.y + v.stage.height / 2];
  const onScreen = async (v, name) => { const png = await device.screenshot({ path: join(OUT, `${name}.png`) }); return pixels(png, { x: v.stage.x * v.dpr, y: (v.stage.y + v.inset) * v.dpr, width: v.stage.width * v.dpr, height: v.stage.height * v.dpr }); };
  const resumed = async () => (await device.shell('dumpsys activity activities | grep -m1 ResumedActivity')).toString();
  try {
    await page.evaluate(mountMoment, { video });
    const list = await read();
    if (list.row) await tap(list, list.row.x, list.row.y);
    // تتجهز وحدها: لا لمسة على البطاقة
    const ready = steps.ready = await until((v) => v.phase === 'ready' && v.still, 45_000, 'لم تتجهز وحدها');
    if (!ready.seen || ready.stars !== 5 || !/نواف|رشّح|Journey/.test(ready.text)) fail('البطاقة غير ظاهرة أو بلا نجومها');
    await tap(ready, ...middle(ready));
    const playing = await until((v) => v.phase === 'playing', 5_000, 'الضغطة لم تشغّلها');
    // من اللمسة كما سجّلها المتصفح نفسه إلى أول «يعمل» من المشغّل
    const t = playing.log.findLast((x) => x.phase === 'playing');
    await wait(700);
    steps.inPlace = await onScreen(playing, 'moment-in-place');
    if (steps.inPlace.colors < 4 || steps.inPlace.light < 0.3) fail('الفيديو غير ظاهر في مكان البطاقة');
    if (/PlayerActivity/.test(await resumed())) fail('فُتح المشغّل الكامل بدل أن يعمل في مكانه');
    const before = await read();
    await tap(before, ...middle(before));
    // يكبر: لا لحظة سوداء. لقطات متتابعة من الجهاز أثناء الانتقال
    steps.grow = [];
    for (let i = 0; i < 8; i++) { const png = await device.screenshot(); const p = await pixels(png, { x: 0, y: 0, width: 1e5, height: 1e5 }, 40); steps.grow.push(Math.round(p.light * 100)); if (/PlayerActivity/.test(await resumed()) && i > 2) break; }
    const end = Date.now() + 10_000;
    while (!/PlayerActivity/.test(await resumed())) { if (Date.now() > end) fail('المشغّل لم يفتح'); await wait(150); }
    await wait(900);
    await device.screenshot({ path: join(OUT, 'moment-grown.png') });
    if (steps.grow.some((x) => x < 4)) fail('شاشة سوداء أثناء الانتقال');
    // نهاية المقطع: «أكمل الحلقة» و«أعد المقطع»
    await wait(7_500);
    await device.shell('uiautomator dump /sdcard/moment.xml');
    const tree = (await device.shell('cat /sdcard/moment.xml')).toString();
    await device.screenshot({ path: join(OUT, 'moment-ended.png') });
    if (!/أكمل الحلقة/.test(tree) || !/أعد المقطع/.test(tree)) fail('نهاية المقطع بلا فعليها');
    await device.shell('input keyevent 4');
    await wait(1_600);
    await device.screenshot({ path: join(OUT, 'moment-returned.png') });
    const back = steps.back = await read();
    if (/PlayerActivity/.test(await resumed()) || !back.seen) fail('الرجوع لم يُعد البطاقة ظاهرة');
    await page.evaluate(closeMoment);
    // بلا مصدر: البطاقة نفسها تقولها ومعها الزر
    await page.evaluate(mountMoment, { video: null });
    const again = await read();
    if (again.row) await tap(again, again.row.x, again.row.y);
    steps.none = await until((v) => v.phase === 'nosource', 30_000, 'بلا مصدر ولم تقل ذلك');
    await device.screenshot({ path: join(OUT, 'moment-nosource.png') });
    if (!/لا مصدر لديك لهذا العمل/.test(steps.none.text) || !steps.none.acts.includes('أضف مصدرًا')) fail('جملة «بلا مصدر» أو زرها غائب');
    const first = ready.log.find((x) => x.phase === 'finding');
    return { readyAloneMs: ready.log.find((x) => x.phase === 'ready').ms - first.ms, playingAt: t?.ms ?? null, inPlace: steps.inPlace, grow: steps.grow };
  } finally { await page.evaluate(closeMoment).catch(() => {}); }
});

await journey('«المشاهدة» (31 ديسمبر): ترتيب اللغات في الإعدادات هو ما يعمل في المشغّل من ملف أوله روسي، والاختيار من داخله يُحفظ للعمل وحده، والقفزة والحلقة التالية كما ضُبطتا', async () => {
  const page = await appPage(device, PKG, 60_000);
  const video = `https://raw.githubusercontent.com/${process.env.GITHUB_REPOSITORY ?? 'vu1a/VANTARA'}/${process.env.GITHUB_SHA ?? 'main'}/tools/fixtures/languages.mkv`;
  const wait = (ms) => new Promise((r) => setTimeout(r, ms)), steps = {};
  const fail = (why) => { throw new Error(`${why}: ${JSON.stringify(steps).slice(0, 1500)}`); };
  const screen = async () => { await device.shell('rm -f /sdcard/tune.xml; uiautomator dump /sdcard/tune.xml'); return nodes((await device.shell('cat /sdcard/tune.xml')).toString()); };
  const size = /(\d+)x(\d+)/.exec((await device.shell('wm size')).toString()).slice(1).map(Number).sort((a, b) => b - a);
  const press = async (text) => { for (let i = 0; i < 6; i++) { const n = (await screen()).find((x) => x.text === text); if (n) { await device.shell(`input tap ${Math.round(n.x)} ${Math.round(n.y)}`); await wait(700); return; } await device.shell(`input tap ${Math.round(size[0] / 2)} ${Math.round(size[1] * 0.3)}`); await wait(700); } steps.tree = (await screen()).map((x) => x.text).filter(Boolean); fail(`«${text}» غير ظاهر`); };
  const resumed = async () => (await device.shell('dumpsys activity activities | grep -m1 ResumedActivity')).toString();
  /**
   * زر من أزرار المشغّل. قراءة الشاشة تنتظر سكونها، والفيديو العامل لا يسكن: يُوقف أولًا كما يفعل من يريد القائمة.
   * والقراءة أبطأ من بقاء الأزرار (خمس ثوانٍ): يُعرف مكان الزر، ثم تُنتظر حتى تختفي، ثم تُظهرها لمسة ويُلمس الزر فورًا.
   */
  const control = async (text) => {
    const mid = Math.round(size[0] / 2), show = () => device.shell(`input tap ${mid} ${Math.round(size[1] * 0.3)}`);
    let seen = await screen();
    for (let i = 0; i < 4 && !seen.some((x) => x.text === 'تشغيل'); i++) {
      await show(); await wait(500);
      await device.shell(`input tap ${mid} ${Math.round(size[1] / 2)}`); await wait(700);
      seen = await screen();
    }
    const at = seen.find((x) => x.text === text);
    if (!at) { steps.tree = seen.map((x) => x.text).filter(Boolean); fail(`«${text}» غير ظاهر`); }
    await wait(7_000); await show(); await wait(450);
    await device.shell(`input tap ${Math.round(at.x)} ${Math.round(at.y)}`); await wait(900);
    return seen;
  };
  /** يفتح المشغّل ويرجع الصوت المختار كما تقوله قائمته. */
  const plays = async (episode, shot) => {
    await page.evaluate(playLanguages, { video, episode });
    const end = Date.now() + 15_000; while (!/PlayerActivity/.test(await resumed())) { if (Date.now() > end) fail('المشغّل لم يفتح'); await wait(200); }
    await wait(5_000);
    await control('الصوت');
    const list = await screen(), names = ['الروسية', 'اليابانية', 'الإنجليزية'];
    await device.screenshot({ path: join(OUT, `${shot}.png`) });
    if (names.some((n) => !list.some((x) => x.text === n))) { steps.list = list.map((x) => x.text).filter(Boolean); fail('أصوات الملف ليست كلها في القائمة'); }
    return list.find((x) => names.includes(x.text) && x.selected)?.text ?? null;
  };
  const leave = async () => { for (let i = 0; i < 4 && /PlayerActivity/.test(await resumed()); i++) { await device.shell('input keyevent 4'); await wait(900); } };
  try {
    await page.evaluate(forgetLanguages); await page.reload(); await page.waitForFunction(() => document.readyState === 'complete', null, { timeout: 45_000 });
    // القشرة هي من يسمع اختيار المشغّل ويحفظه (shell/tune.js)، كما هي عند المستخدم حين يفتح حلقة
    await boot(page, { section: 'anime' });
    await page.evaluate(openLanguages);
    steps.settings = await page.evaluate(readLanguages, { visibleSrc: VISIBLE_FN });
    await page.screenshot({ path: join(OUT, 'tune-languages.png') }).catch(() => {});
    if (steps.settings.order.join() !== 'ja,en' || !steps.settings.shown || steps.settings.says !== 'اليابانية') fail('صفحة اللغات ليست كما يجب');
    if ((steps.first = await plays(1, 'tune-player-japanese')) !== 'اليابانية') fail('ملف أوله روسي لم يعمل باليابانية');
    await leave();
    await page.evaluate(raiseLanguage, 'en');
    steps.changed = await page.evaluate(readLanguages, { visibleSrc: VISIBLE_FN });
    if ((steps.second = await plays(2, 'tune-player-english')) !== 'الإنجليزية') fail('تغيير الترتيب في الإعدادات لم يصل المشغّل');
    // «لهذا العمل» من داخل المشغّل: الروسية، ولا تمس غيره
    await press('لهذا العمل'); await press('الروسية'); await leave(); await wait(800);
    steps.saved = await page.evaluate(savedLanguages);
    if (steps.saved.work[0] !== 'ru' || steps.saved.always[0] !== 'en' || steps.saved.other[0] !== 'en') fail('اختيار المشغّل لم يُحفظ لهذا العمل وحده');
    if ((steps.third = await plays(3, 'tune-player-work')) !== 'الروسية') fail('الحلقة التالية نسيت اختيار العمل');
    // القفزة والحلقة التالية: ما ضبطه في الإعدادات مكتوب على زر المشغّل وفي «المزيد»
    await leave();
    steps.watching = await page.evaluate(setWatching);
    await plays(4, 'tune-player-watching');
    await device.shell('input keyevent 4'); await wait(700);
    // لمستان متتاليتان على محاكٍ بطيء قد تخفي إحداهما الأزرار بدل أن تُظهرها: يُعاد الفتح، والقائمة نفسها شرط النجاح
    let bar = await control('المزيد');
    // متوقف الآن: لا يُبقي الشاشة مضاءة (كانت تبقى حتى تفرغ البطارية بعد مؤقت النوم). يُسجَّل ما يقوله النظام
    steps.awakePaused = (await device.shell('dumpsys window windows | grep -A12 PlayerActivity | grep -c KEEP_SCREEN_ON')).toString().trim();
    for (steps.tries = 1; steps.tries < 3 && !(await screen()).some((x) => x.text === 'مؤقت النوم'); steps.tries += 1) bar = await control('المزيد');
    steps.jump = bar.map((x) => x.text).filter((t) => /^(?:تقديم|رجوع) \d/.test(t));
    steps.more = (await screen()).map((x) => x.text).filter(Boolean);
    await device.screenshot({ path: join(OUT, 'tune-player-more.png') });
    if (!steps.jump.includes('تقديم 30 ثانية') || !steps.more.includes('تعمل بعد 5 ثوانٍ') || !steps.more.includes('مؤقت النوم')) fail('ضبط المشاهدة لم يصل المشغّل');
    return { first: steps.first, second: steps.second, third: steps.third, jump: steps.jump, awakePaused: steps.awakePaused };
  } finally { await leave(); await page.evaluate(closeLanguages).catch(() => {}); await page.evaluate(forgetLanguages).catch(() => {}); }
});

await journey('أزرار الصوت في القراءة (31 ديسمبر): زر الجهاز نفسه يقلّب لمن اختار ولا يغيّر الصوت، وبعد الخروج يعود للصوت', async () => {
  const page = await appPage(device, PKG, 60_000);
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const level = async () => /volume is (\d+)/.exec((await device.shell('cmd media_session volume --stream 3 --get')).toString())?.[1] ?? null;
  const press = async (code) => { await device.shell(`input keyevent ${code}`); await wait(500); };
  if (!await page.evaluate(listenVolume, true)) throw new Error('الجسر لا يعرف أزرار الصوت');
  try {
    const before = await level();
    await press(25); await press(24); await press(25);
    const turns = await page.evaluate(volumeTurns), after = await level();
    if (turns.join() !== '1,-1,1' || before !== after) throw new Error('التقليب بأزرار الصوت: ' + JSON.stringify({ turns, before, after }));
    await page.evaluate(releaseVolume); await wait(400);
    // بلا صوت يعمل: أندرويد يجعل الضغطة الأولى تُظهر لوحة الصوت وحدها، والتي بعدها تغيّره
    await press(25); await press(25); await press(25);
    const later = await page.evaluate(volumeTurns), quieter = await level();
    if (later.length !== 3 || (before !== null && quieter === before)) throw new Error('الأزرار لم تعد للصوت بعد الخروج: ' + JSON.stringify({ later, before, quieter }));
    return { turns, before, quieter };
  } finally { await page.evaluate(releaseVolume).catch(() => {}); }
});

await journey('ضبط التورنت (31 ديسمبر): يصل المحرك الأصلي بقيمه، وما خرج عن الحدود الآمنة يُقص، والأساس كما كان', async () => {
  const page = await appPage(device, PKG, 60_000);
  const { before, wild, same } = await page.evaluate(torrentTune);
  if (!before.on || before.peers !== 400 || before.down !== 0 || !same) throw new Error('الأساس تغيّر: ' + JSON.stringify(before));
  if (wild.down !== 256 * 1024 || wild.up !== 0 || wild.peers !== 400 || wild.warm !== 'wifi' || wild.idleBytes !== 0 || !wild.wifiOnly) throw new Error('الحدود الآمنة: ' + JSON.stringify(wild));
  return { wild };
});

await journey('الحسابات المرتبطة (31 ديسمبر): الجسر يصل الخدمة ويرفض الإزالة، والسر مشفّر، والرجوع من المتصفح يصل هذا التطبيق', async () => {
  const page = await appPage(device, PKG, 60_000);
  const { open, removal, kept, gone } = await page.evaluate(linkBridge);
  // أي رد من AniList نفسه (200، أو 429 حين تزدحم شبكة المحاكي) يثبت أن الجسر وصل
  if (!(open.status >= 200)) throw new Error('الخدمة لم ترد: ' + JSON.stringify(open));
  if (removal.refused !== 'link_not_allowed') throw new Error('طلب إزالة لم يُرفض: ' + JSON.stringify(removal));
  if (kept !== 'x' || gone !== null) throw new Error(`السر: ${kept} ثم ${gone}`);
  await device.shell(`am start -W -a android.intent.action.VIEW -c android.intent.category.BROWSABLE -d '${PKG}://link/mal?code=a&state=b'`);
  let back = null;
  for (let i = 0; i < 20 && !back; i++) { await new Promise((r) => setTimeout(r, 250)); back = await page.evaluate(linkBack); }
  if (back !== `${PKG}://link/mal?code=a&state=b`) throw new Error('الرجوع لم يصل: ' + back);
  return { status: open.status };
});

await journey('البطاقات وصفحات العمل (23 ديسمبر): السنة والعناوين على خط واحد، والرقم العشري داخل عموده، و«الموسم أولًا» يبدّل الموسم بصوره', async () => {
  const page = await appPage(device, PKG, 60_000);
  await page.waitForFunction(() => document.readyState === 'complete', null, { timeout: 45_000 });
  const layout = await page.evaluate(measureLayout);
  if (layout.metaTops.length !== 1) throw new Error('السنة ليست على خط واحد: ' + JSON.stringify(layout));
  if (layout.headingEdges.length !== 1) throw new Error('عناوين صفحة العمل ليست على حافة واحدة: ' + JSON.stringify(layout));
  if (layout.lines.length !== 2 || layout.lines[0] >= layout.lines[1]) throw new Error('اسم الحلقة وعدد ما شوهد ليسا بسطرين: ' + JSON.stringify(layout));
  if (layout.numberOverflow > 1) throw new Error('رقم الفصل العشري يخرج من عموده: ' + JSON.stringify(layout));
  const opening = await page.evaluate(openingUnderLoad);
  if (!opening.still && (opening.dimming !== 1 || opening.most !== 1 || opening.cover < 0.95 || opening.back > 0.05 || opening.left || !opening.clean || opening.answered > 1500)) throw new Error('فتح عمل والمعالج مشغول: ' + JSON.stringify(opening));
  const seasons = await page.evaluate(openSeasons);
  if (seasons.cards !== 3 || seasons.images !== 3 || String(seasons.words) !== 'false,true,true' || String(seasons.wide) !== 'true,false,false' || !seasons.same || seasons.title !== 'الموسم الثالث' || seasons.action !== 'ابدأ الموسم' || seasons.episodes !== 6 || !seasons.opened || !seasons.closed || seasons.stretch > 0.06 || seasons.drag.stayed !== 'الموسم الثالث' || seasons.drag.landed !== 'الموسم الثاني' || !seasons.onScreen || seasons.overflow.length || seasons.sideways > 1) throw new Error('«الموسم أولًا»: ' + JSON.stringify(seasons));
  return { layout, seasons };
});

await journey('بطاقات الآيباد (30 ديسمبر): ضغطة مطولة حقيقية تفتح نافذة العمل من غلافها ولا تفتحه، ولمسة خارجها تغلقها، والجوال كما كان', async () => {
  const page = await appPage(device, PKG, 60_000);
  await page.waitForFunction(() => document.readyState === 'complete', null, { timeout: 45_000 });
  const wait = (ms) => new Promise((r) => setTimeout(r, ms)), steps = {};
  const fail = (why) => { throw new Error(`${why}: ${JSON.stringify(steps)}`); };
  const px = (at, p) => `${Math.round(p.x * at.dpr)} ${Math.round(p.y * at.dpr)}`;
  try {
    // الجوال: الضغطة نفسها لا تفتح شيئًا
    const phone = await page.evaluate(mountCards, { tablet: false });
    await device.shell(`input swipe ${px(phone, phone)} ${px(phone, phone)} 1200`); await wait(1200);
    steps.phone = await page.evaluate(readCards);
    if (steps.phone.air || steps.phone.live) fail('نافذة البطاقة وصلت الجوال');
    await page.evaluate(closeCards);
    const at = await page.evaluate(mountCards, { tablet: true });
    await page.evaluate(quietPage);
    await device.shell(`input swipe ${px(at, at)} ${px(at, at)} 1200`);
    for (let i = 0; i < 20 && !(steps.open = await page.evaluate(readCards)).air; i++) await wait(250);
    await wait(900);
    steps.open = await page.evaluate(readCards);
    await page.screenshot({ path: join(OUT, 'card-window.png') }).catch(() => {});
    if (!steps.open.air) fail('الضغطة المطولة لا تفتح نافذة البطاقة');
    if (steps.open.opened) fail('رفع الإصبع بعد الضغطة المطولة فتح العمل');
    if (!steps.open.inside || !steps.open.covers || !steps.open.scene || !steps.open.reach || steps.open.ink < 0.95) fail('النافذة ليست كما تُرى');
    await device.shell(`input tap ${px(at, steps.open.go)}`); await wait(1000);
    steps.play = await page.evaluate(readCards);
    if (steps.play.played !== 1 || steps.play.air) fail('زر «أكمل» لا يعمل بلمسة، أو بقيت النافذة بعده');
    await device.shell(`input swipe ${px(at, at)} ${px(at, at)} 1200`); await wait(1800);
    await device.shell(`input tap ${px(at, at.outside)}`); await wait(1200);
    steps.shut = await page.evaluate(readCards);
    if (steps.shut.air || steps.shut.opened) fail('لمسة خارجها لا تغلقها');
    await device.shell(`input tap ${px(at, at)}`); await wait(900);
    steps.tap = await page.evaluate(readCards);
    if (steps.tap.opened !== 1) fail('اللمسة لا تفتح العمل');
    return steps;
  } finally { await page.evaluate(closeCards).catch(() => {}); }
});

await journey('المظهر ورئيسيتي (30 ديسمبر): المعاينة الحية تظهر بفنها داخل WebView ولا يبقى منها إطار ولا ذاكرة بعد المغادرة، وترتيب الرئيسية يبقى بعد إعادة تشغيل التطبيق', async () => {
  let page = await appPage(device, PKG, 60_000);
  await page.waitForFunction(() => document.readyState === 'complete', null, { timeout: 45_000 });
  const look = await page.evaluate(openLook, { visibleSrc: VISIBLE_FN, shotMs: 600 });
  await page.screenshot({ path: join(OUT, 'settings-look.png') }).catch(() => {});
  const after = await page.evaluate(leaveLook);
  if (look.ms == null || !look.art) throw new Error('المعاينة لم تظهر بفنها: ' + JSON.stringify(look));
  if (look.names.length < 3) throw new Error('الأنماط غير ظاهرة: ' + JSON.stringify(look));
  if (after.frames) throw new Error('إطار معاينة بقي بعد المغادرة: ' + JSON.stringify(after));
  const saved = await page.evaluate(arrangeHome);
  // إصبع حقيقي على مقبض داخل ورقة تُمرَّر: السحب يرتّب، ولا تأخذه الورقة تمريرًا
  const grip = await page.evaluate(mountSetOrder, SET_JOURNEY), dot = (v) => Math.round(v * grip.dpr);
  let order = await page.evaluate(readSetOrder);
  const rest = order.top;
  for (const ms of [900, 1600, 2400]) {
    await device.shell(`input swipe ${dot(grip.from.x)} ${dot(grip.from.y)} ${dot(grip.to.x)} ${dot(grip.to.y - 8)} ${ms}`);
    for (let i = 0; i < 20; i++) { await new Promise((r) => setTimeout(r, 200)); order = await page.evaluate(readSetOrder); if (!order.stuck) break; }
    if (order.names[0] === 'Trending') break;
  }
  await page.screenshot({ path: join(OUT, 'settings-set-order.png') }).catch(() => {});
  await page.evaluate(closeSetOrder);
  if (!grip.scrolls || order.names.join() !== 'Trending,Action,Detective' || order.stuck || Math.abs(order.top - rest) > 2) throw new Error('ترتيب الكتالوجات بالإصبع: ' + JSON.stringify({ grip, rest, order }));
  await page.evaluate(placeTile);
  await page.evaluate(placeSet, SET_JOURNEY);
  // كما يفعل المستخدم: يخرج للشاشة الرئيسية ثم يُغلق. WebView يكتب التخزين حين يغيب التطبيق لا لحظة الضغط
  await device.shell('input keyevent HOME');
  await new Promise((r) => setTimeout(r, 2500));
  await device.shell(`am force-stop ${PKG}`);
  await device.shell(`am start -W -n ${PKG}/com.vantara.app.MainActivity`);
  page = await appPage(device, PKG, 60_000);
  await page.waitForFunction(() => document.readyState === 'complete', null, { timeout: 45_000 });
  const read = await page.evaluate(readArranged);
  const tile = await page.evaluate(seeTile, { visibleSrc: VISIBLE_FN });
  if (tile.name !== 'ليالي الرعب' || !tile.visible || !tile.image || tile.height < 100 || tile.script !== null || tile.opened?.genre !== 'Horror' || !tile.opened.art) throw new Error('بلاطة الكتالوج بعد إعادة التشغيل: ' + JSON.stringify(tile));
  const set = await page.evaluate(seeSet, { visibleSrc: VISIBLE_FN, ...SET_JOURNEY });
  if (set.row.title !== 'نجم' || set.row.names.join() !== 'anime,سهرة' || !set.row.side || !set.row.visible.every(Boolean) || !set.row.images.every(Boolean)) throw new Error('مجموعة الكتالوجات بعد إعادة التشغيل: ' + JSON.stringify(set));
  if (set.opened.title !== 'anime' || !set.opened.seen || !set.opened.told || JSON.stringify(set.opened.shelves) !== JSON.stringify([['Action', 12, false], ['Gone', 0, true]])) throw new Error('صفحة المجلد: ' + JSON.stringify(set));
  await page.evaluate(forgetArranged);
  if (read.hero !== 'top' || read.genres || !read.top || read.scope !== 'account') throw new Error('ترتيب الرئيسية لم يبق بعد إعادة التشغيل: ' + JSON.stringify({ saved, read }));
  return { look, after, read, set, order };
});

// بلاغ المالك (1 يناير 2027): «أختار بنر ثاني يومض ويصير أسود جزءًا من الثانية». ما يراه لا ما يُحسب: لقطات من أول الاختيار حتى يستقر
await journey('المظهر (1 يناير): اختيار شكل آخر لصفحة العمل أو البنر يذوب من السابق إلى الجديد، ولا تسودّ المعاينة لحظة', async () => {
  // مسرح وحده كالرحلة التي قبلها: هذا الجزء قد يكون على شاشة الدخول، بلا رئيسية تُنتظر
  const page = await appPage(device, PKG, 60_000);
  await page.waitForFunction(() => document.readyState === 'complete', null, { timeout: 45_000 });
  const at = await page.evaluate(mountPicks);
  if (!at.ready) throw new Error('المعاينة لم تفتح: ' + JSON.stringify(at));
  const lit = async () => page.evaluate(async (jpg) => {
    const bmp = await createImageBitmap(await (await fetch(`data:image/jpeg;base64,${jpg}`)).blob()), c = new OffscreenCanvas(32, 32), g = c.getContext('2d');
    g.drawImage(bmp, 0, 0, 32, 32);
    const d = g.getImageData(0, 0, 32, 32).data; let sum = 0;
    for (let i = 0; i < d.length; i += 4) sum += d[i] + d[i + 1] + d[i + 2];
    return Math.round(sum / 3072);
  }, (await page.screenshot({ clip: at.clip, type: 'jpeg', quality: 70 })).toString('base64'));
  const picks = [];
  for (const [tool, i] of [['style', 1], ['style', 2], ['banner', 1], ['banner', 0]]) {
    const before = await lit(), name = await page.evaluate(pickLook, { tool, i }), seen = [];
    for (const t0 = Date.now(); Date.now() - t0 < 2200;) seen.push(await lit());
    const after = await lit(), { low, frames } = await page.evaluate(readPick);
    picks.push({ name, before, after, seen, low, frames });
  }
  await page.screenshot({ path: join(OUT, 'look-picked.png') }).catch(() => {});
  const left = await page.evaluate(leaveLook);
  const dark = picks.filter((p) => !p.name || p.low < 0.95 || Math.min(...p.seen) < 0.6 * Math.min(p.before, p.after));
  if (dark.length || left.frames) throw new Error('المعاينة اسودّت بين شكلين: ' + JSON.stringify({ at, dark, left }));
  return { web: at.web, picks };
});

await journey('صفوف كتالوجات الإضافات (23 ديسمبر): بلا اختيار لا يُضاف للرئيسية شيء ولا تُسأل إضافة، والمختار يظهر بعد كل الأقسام', async () => {
  const page = await appPage(device, PKG, 60_000);
  await page.waitForFunction(() => document.readyState === 'complete', null, { timeout: 45_000 });
  const out = await page.evaluate(addonRows);
  if (out.without.rows || out.without.asked || !out.saved || out.cards !== 3 || !out.shown || out.title !== 'Journey Movies' || out.order.join() !== 'journey-genres,cn-addon-rows,cn-credit') throw new Error('صفوف الإضافات: ' + JSON.stringify(out));
  return out;
});

await journey('رجوع بعد غياب 5 أيام (30 ديسمبر): المحفوظ فورًا، ثم أحدث ما كشفه الأعضاء على شاشة الرئيسية خلال ثانيتين، بلا مصادر على الجهاز وبلا ضغطة، والمتراكم كله يُحفظ في SQLite', async () => {
  const start = async () => {
    await device.shell(`am force-stop ${PKG}`);
    await device.shell(`am start -W -n ${PKG}/com.vantara.app.MainActivity`);
    const page = await appPage(device, PKG, 60_000);
    await page.waitForFunction(() => document.readyState === 'complete', null, { timeout: 45_000 });
    return page;
  };
  const userId = `returning-${Date.now()}`;
  // قبل الغياب: آخر مرة فتح فيها، بلا شبكة. ما يظهر من الجهاز وحده
  let page = await start();
  const alone = await page.evaluate(returnAfterAbsence, { visibleSrc: VISIBLE_FN, userId, offline: true });
  await page.evaluate(endReturn);
  if (alone.oldMs == null || alone.newestMs != null) throw new Error('المحفوظ على الجهاز لم يظهر بلا شبكة: ' + JSON.stringify(alone));
  // العودة: إقلاع بارد، والأعضاء كشفوا في غيابه
  page = await start();
  const out = await page.evaluate(returnAfterAbsence, { visibleSrc: VISIBLE_FN, userId });
  await page.screenshot({ path: join(OUT, 'return-after-absence.png') }).catch(() => {});
  await page.evaluate(endReturn);
  console.log(`بلا شبكة: المحفوظ ${alone.oldMs}ms. العودة: أول بطاقة ${out.firstMs}ms، المحفوظ ${out.oldMs}ms، الأحدث ${out.newestMs}ms\nزمن كل مرحلة (من التركيب):\n  ${out.trace.join('\n  ')}`);
  // ما يراه المستخدم: أول بطاقة لا تنتظر الشبكة. شبكة ردّت قبل قاعدة الجهاز تعرض الأحدث مباشرة (465ms، 31 ديسمبر 2026) وهذا أفضل
  // له، فالمقياس زمن أول بطاقة مقابل زمنها بلا شبكة، لا ترتيب القديم والجديد
  if (out.firstMs == null || out.firstMs > alone.oldMs + 500 || out.oldMs > out.newestMs) throw new Error('القسم انتظر الشبكة أو الجسر قبل أن يعرض المحفوظ: ' + JSON.stringify({ alone: alone.oldMs, ...out }));
  if (out.newestMs == null || out.newestMs > 2000) throw new Error('أحدث ما كشفه الأعضاء لم يظهر خلال ثانيتين: ' + JSON.stringify(out));
  if (!/قبل 5 دقائق|قبل 6 دقائق/.test(out.when) || !out.page?.includes('Journey Work 1')) throw new Error('الوقت أو شاشة «آخر التحديثات»: ' + JSON.stringify(out));
  if (out.stored !== 1540) throw new Error('المتراكم ناقص في مخزن الجهاز: ' + JSON.stringify(out));
  return { ...out, offlineMs: alone.oldMs };
});

// الجهاز وLuna بديلان بتوقيت ثابت: لا نماذج على المحاكي ولا مفتاح. يثبت القارئ والخط والطبقة والمخزن في WebView الحقيقي، لا سرعة Kotlin
await journey('ترجمة فصل (30 ديسمبر): يُقرأ بالعربي فوق الصفحة قبل صورتها، ثم تحل الصورة محله، والصفحات التالية تسبق القارئ، والعودة بلا شبكة تعرض المحفوظ', async () => {
  const page = await appPage(device, PKG, 60_000);
  await page.waitForFunction(() => document.readyState === 'complete', null, { timeout: 45_000 });
  const dpr = await page.evaluate(() => devicePixelRatio);
  const press = (x, y, ms) => device.shell(`input swipe ${Math.round(x * dpr)} ${Math.round(y * dpr)} ${Math.round(x * dpr)} ${Math.round(y * dpr)} ${ms}`);
  return translateJourney(page, { press, shot: (name) => page.screenshot({ path: join(OUT, `${name}.png`) }).catch(() => {}) });
});

await journey('خطوط الذروة (31 ديسمبر): لكل لحظة خطها ولونها من الحزمة نفسها، والصراخ العادي نظيف، والكلمة المتكررة لا تتمزّق بالشكل نفسه', async () => {
  const page = await appPage(device, PKG, 60_000);
  await page.waitForFunction(() => document.readyState === 'complete', null, { timeout: 45_000 });
  try { return await peakFaces(page); } finally { await page.screenshot({ path: join(OUT, 'peak-faces.png') }).catch(() => {}); await clearPeak(page); }
});

await journey('أصوات الترجمة (2 يناير): الغضب المهزوز والنظام والكتاب والخوف، لكلٍّ خطه من شكل الأصل والقصة، والعادي عادي ولو ظُنّ همسًا', async () => {
  const page = await appPage(device, PKG, 60_000);
  await page.waitForFunction(() => document.readyState === 'complete', null, { timeout: 45_000 });
  try { const said = await voiceFaces(page); await page.screenshot({ path: join(OUT, 'translation-voices.png') }).catch(() => {}); return said; } finally { await clearPeak(page).catch(() => {}); }
});

await journey('مفتاح الترجمة (30 ديسمبر): الورقة ظاهرة، والمفتاح المرفوض لا يُحفظ ولا يبقى في الصفحة ولا في سجل الجهاز', async () => {
  const page = await appPage(device, PKG, 60_000);
  await page.waitForFunction(() => document.readyState === 'complete' && globalThis.Capacitor?.Plugins?.Translation, null, { timeout: 45_000 });
  const key = `sk-proj-journey${Date.now()}NotARealKeyNotARealKey`;
  const out = await page.evaluate(pasteWrongKey, { key, visibleSrc: VISIBLE_FN });
  await page.screenshot({ path: join(OUT, 'translation-key.png') }).catch(() => {});
  const log = (await device.shell('logcat -d -t 4000')).toString();
  await page.evaluate(() => document.querySelector('#journeyKey')?.remove());
  if (!out.field || !out.said || out.left || out.set || log.includes(key)) throw new Error('المفتاح: ' + JSON.stringify({ ...out, inLog: log.includes(key) }));
  return out;
});

await journey('رمز خادمك (30 ديسمبر): يُحفظ مشفّرًا بمفتاح الجهاز، والقديم المكشوف ينتقل ويُمحى، ولا يظهر على القرص ولا في السجل', async () => {
  const page = await appPage(device, PKG, 60_000);
  await page.waitForFunction(() => document.readyState === 'complete' && globalThis.Capacitor?.Plugins, null, { timeout: 45_000 });
  const token = `cf-journey-${Date.now()}-not-a-real-token`;
  const out = await page.evaluate(async (token) => {
    const { adoptPlain, available, dropSecret, getSecret, putSecret } = await import('/lib/secret-store.js');
    const old = 'vantara.server.update-token:journey';
    localStorage.setItem(old, token);
    const ready = await available();
    await adoptPlain('cloudflare:journey', old);
    const moved = (await getSecret('cloudflare:journey')) === token && localStorage.getItem(old) === null;
    const other = await getSecret('cloudflare:someone');
    await putSecret('cloudflare:journey-2', `${token}-2`);
    return { ready, moved, other };
  }, token);
  const disk = String(await device.shell(`run-as ${PKG} sh -c 'ls no_backup/secrets | wc -l; cat no_backup/secrets/* | grep -c journey; grep -rl ${token} no_backup shared_prefs files databases 2>/dev/null | head -3'`)).trim().split('\n').map((x) => x.trim());
  const log = String(await device.shell('logcat -d -t 4000'));
  const gone = await page.evaluate(async () => { const { dropSecret, getSecret } = await import('/lib/secret-store.js'); await dropSecret('cloudflare:journey'); await dropSecret('cloudflare:journey-2'); return (await getSecret('cloudflare:journey')) === null; });
  if (!out.ready || !out.moved || out.other !== null || disk[0] !== '2' || disk[1] !== '0' || disk.length > 2 || log.includes(token) || !gone) throw new Error('سر الجهاز: ' + JSON.stringify({ ...out, disk, inLog: log.includes(token), gone }));
  return { ...out, files: disk[0] };
});

await journey('مستودع إضافات جديد في الحساب (30 ديسمبر): لا يُضاف شيء قبل ضغطة حقيقية، و«لا» تبقى بعد إعادة التشغيل، و«أضف» تجلب إضافاته، والمحرك الأصلي يرفض بصمة لا تطابق', async () => {
  const page = await appPage(device, PKG, 60_000);
  await page.waitForFunction(() => document.readyState === 'complete', null, { timeout: 45_000 });
  const dpr = await page.evaluate(() => devicePixelRatio);
  const press = async (selector) => {
    const at = await page.evaluate((s) => { const r = document.querySelector(s).getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; }, selector);
    await device.shell(`input tap ${Math.round(at.x * dpr)} ${Math.round(at.y * dpr)}`);
    await new Promise((r) => setTimeout(r, 900));
    return page.evaluate(readRepositoryQuestion);
  };
  await page.evaluate(mountRepositoryQuestion);
  const asked = await page.evaluate(readRepositoryQuestion);
  const buttons = await page.evaluate(readButtons, '.vask button');
  await page.screenshot({ path: join(OUT, 'repository-question.png') }).catch(() => {});
  const refused = await press('.vask__no');
  await page.evaluate(restartRepositoryQuestion, false);
  const restarted = await page.evaluate(readRepositoryQuestion);
  await page.evaluate(restartRepositoryQuestion, true);
  const added = await press('.vask__yes');
  await page.evaluate(closeRepositoryQuestion);
  if (!asked.shown || asked.place !== 'repo.journey.example' || asked.images || asked.focused || asked.repos || asked.installed || buttons.length !== 2 || buttons.some((b) => !b.seen || b.height < 44)) throw new Error('السؤال: ' + JSON.stringify({ asked, buttons }));
  if (refused.shown || refused.repos || restarted.shown || restarted.repos) throw new Error('«لا»: ' + JSON.stringify({ refused, restarted }));
  if (added.shown || added.repos !== 1 || added.installed !== 2) throw new Error('«أضف»: ' + JSON.stringify(added));
  // المحرك الأصلي نفسه (شبكة المحاكي): عنوان المستودع الرسمي ببصمة أخرى لا يُسجَّل
  const native = await page.evaluate(async () => {
    const { KEIYOUSHI } = await import('/lib/extension-engine.js');
    const plugin = globalThis.Capacitor.Plugins.ExtensionEngine;
    const had = (await plugin.repos()).repos.length;
    const error = await plugin.addRepo({ url: KEIYOUSHI.url, fingerprint: 'ab'.repeat(32) }).then(() => null, (e) => String(e?.message ?? e));
    return { error, added: (await plugin.repos()).repos.length - had };
  });
  if (!native.error || native.added) throw new Error('المحرك قبل بصمة لا تطابق: ' + JSON.stringify(native));
  return { asked, native: native.error };
});

await journey('موقع يطلب التحقق (30 ديسمبر): الإلغاء لا يعيد فتحه، وتحقق واحد يعيد كل صفحات الموقع وحدها، ولا يمس موقعًا آخر', async () => {
  const page = await appPage(device, PKG, 60_000);
  await page.waitForFunction(() => document.readyState === 'complete', null, { timeout: 45_000 });
  await page.evaluate(mountSiteCheck);
  const dpr = await page.evaluate(() => devicePixelRatio);
  const press = async () => {
    const at = await page.evaluate(() => {
      const b = [...document.querySelectorAll('#siteCheck [data-journey="a"] .addon-source-error button')].find((x) => x.textContent === 'تحقّق الآن');
      b.scrollIntoView({ block: 'center' });
      const r = b.getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    });
    await device.shell(`input tap ${Math.round(at.x * dpr)} ${Math.round(at.y * dpr)}`);
    await new Promise((r) => setTimeout(r, 1500));
  };
  const before = await page.evaluate(readSiteCheck);
  await page.screenshot({ path: join(OUT, 'site-check.png') }).catch(() => {});
  await press();
  const cancelled = await page.evaluate(readSiteCheck, 'verified');
  await press();
  const passed = await page.evaluate(readSiteCheck);
  await page.evaluate(closeSiteCheck);
  if (before.opened || [before.a, before.b, before.c].some((x) => x !== 'waiting')) throw new Error('قبل الضغط: ' + JSON.stringify(before));
  if (cancelled.opened !== 1 || cancelled.a !== 'waiting' || cancelled.b !== 'waiting') throw new Error('بعد الإلغاء: ' + JSON.stringify(cancelled));
  if (passed.opened !== 2 || passed.a !== 'works' || passed.b !== 'works' || passed.c !== 'waiting' || passed.asked.c !== before.asked.c) throw new Error('بعد التحقق: ' + JSON.stringify(passed));
  return { before, passed };
});

await journey('تحديث إضافة مانجا معطوب (30 ديسمبر): المحرك الأصلي يرجع وحده لآخر إصدار سليم بعد إعادة التشغيل، والمصدر يبقى يعمل', async () => {
  const pkg = 'eu.kanade.tachiyomi.extension.ar.manga3asq';
  const state = 'files/extensions/user-repos.json';
  const open = async () => {
    const page = await appPage(device, PKG, 60_000);
    await page.waitForFunction(() => document.readyState === 'complete' && globalThis.Capacitor?.Plugins?.ExtensionEngine, null, { timeout: 45_000 });
    return page;
  };
  const inside = async (command) => (await device.shell(`run-as ${PKG} sh -c '${command}'`)).toString();
  // محاولة سابقة أغلقها النظام في منتصفها تركت الإصدار المعطوب (99.0.0) مثبتًا، فيرفض المحرك «الرجوع» إلى الحقيقي: يُرفع أولًا
  const left = JSON.parse(await inside(`cat ${state} 2>/dev/null || echo {}`) || '{}');
  if (left.extensions?.some((x) => x.pkg === pkg && x.versionName === '99.0.0')) {
    await device.shell(`am force-stop ${PKG}`);
    await inside(`echo ${Buffer.from(JSON.stringify({ ...left, extensions: left.extensions.filter((x) => x.pkg !== pkg) })).toString('base64')} | base64 -d > ${state}`);
    await device.shell(`am start -W -n ${PKG}/com.vantara.app.MainActivity`);
  }
  const real = await (await open()).evaluate(installRealSource, pkg);
  await device.shell(`am force-stop ${PKG}`);
  // ما يتركه تحديث معطوب: الإصدار الحالي ملف كامل ببصمته الصحيحة لا يصلح إضافة، والسليم محفوظ قبله
  const saved = JSON.parse(await inside(`cat ${state}`));
  const row = saved.extensions.find((x) => x.pkg === pkg);
  const { apkUrl, sha256, versionName, lib, sources } = row;
  const broken = Buffer.from('broken update');
  const digest = createHash('sha256').update(broken).digest('hex');
  Object.assign(row, { previous: { apkUrl, sha256, versionName, lib, sources }, sha256: digest, versionName: '99.0.0', versionCode: 990000 });
  await inside(`echo ${broken.toString('base64')} | base64 -d > files/extensions/vault/${pkg}/${digest}.apk`);
  await inside(`echo ${Buffer.from(JSON.stringify(saved)).toString('base64')} | base64 -d > ${state}`);
  await device.shell(`am start -W -n ${PKG}/com.vantara.app.MainActivity`);
  const after = await (await open()).evaluate(openRealSource, { id: real.id, pkg });
  // مفتاحها على الإضافة الحقيقية: المطفأة لا تُسأل، والمشغّلة تُفتح
  const sw = await (await open()).evaluate(switchRealSource, { id: real.id, pkg });
  if (sw.off.opened === 'opened' || sw.off.listed !== false || sw.on.opened !== 'opened') throw new Error('المفتاح بلا أثر: ' + JSON.stringify(sw));
  if (after.error || !after.listed || after.version !== real.version) throw new Error('لم يرجع للإصدار السليم: ' + JSON.stringify({ real, after }));
  return { real, after };
});

await journey('إضافة Stremio أُزيلت من موقعها (30 ديسمبر): النقل الأصلي يوصل رقم الخطأ نفسه للواجهة لا «تعذّر» عامة', async () => {
  const page = await appPage(device, PKG, 60_000);
  await page.waitForFunction(() => document.readyState === 'complete', null, { timeout: 45_000 });
  const out = await page.evaluate(askRemovedAddon);
  if (out.status !== 404) throw new Error('رقم الخطأ لم يصل: ' + JSON.stringify(out));
  return out;
});

// تنشئ حسابًا محليًا وتعيد تشغيل التطبيق: ما بعدها يعمل من داخل الحساب، لا على شاشة الترحيب
await journey('مشاهدة ماتت الواجهة خلفها (30 ديسمبر): الموضع المحفوظ في أندرويد يعود للواجهة عند الإقلاع ويُقرّ', () => recoverWatchJourney({ device, pkg: PKG }));

await journey('أبلغ عن مشكلة (30 ديسمبر): ورقة بخانة واحدة، والمسودة تبقى، و«أُرسل» بعد إقرار الخادم فقط، و«الحقوق والتراخيص» في «المساعدة» أولها أننا لا نرتبط بأحد', async () => {
  const page = await homePage();
  const local = await page.evaluate(reportFromSettings);
  // «المساعدة» نفسها: هنا لأن هذه الرحلة وحدها تصل الإعدادات بحساب
  const rights = await page.evaluate(openRights, VISIBLE_FN);
  if (rights.first !== 'لا ترتبط فانتارا بأي خدمة أو مشروع مذكور هنا، ولا تحظى بتأييده.' || rights.services.length < 14 || rights.marks !== rights.services.length || !['AniList', 'TheTVDB', 'Cloudflare'].every((n) => rights.services.includes(n)) || !rights.artist) throw new Error('صفحة الحقوق ناقصة: ' + JSON.stringify(rights));
  const server = await page.evaluate(reportToServer);
  judgeReport(local, server);
  return { local, said: server.after };
});

await journey('تبديل الحساب عشر مرات (30 ديسمبر): الواجهة القديمة تُحرَّر، والعقد والمستمعات بعد العاشرة قريبة من بعد الأولى', async () => {
  // الرحلة السابقة تترك الإعدادات مفتوحة: يبدأ من إقلاع، ومن «من يشاهد؟» إن سأل
  await device.shell(`am force-stop ${PKG}`);
  await device.shell(`am start -W -n ${PKG}/com.vantara.app.MainActivity`);
  const page = await appPage(device, PKG, 60_000);
  await page.waitForFunction(() => document.querySelector('#home.active, .gate__enter'), null, { timeout: 45_000 });
  await page.evaluate(() => { if (!document.querySelector('#home.active')) document.querySelector('.gate__enter').click(); });
  await page.waitForFunction(() => document.querySelector('#home.active'), null, { timeout: 45_000 });
  return switchTenTimes(page, 'Journey', { snapshot: (text) => writeFileSync(join(OUT, 'after-switches.heapsnapshot'), text) });
});

// صورة المالك ومقطعه من جواله (31 ديسمبر 2026): «حساباتي» تومض ثم يغطيها جدار الأغلفة ويبقى، و«شاهد» يختفي تحت الإصبع ولا يفتح
await journey('تبديل الحساب باللمس (31 ديسمبر): الوجوه والأزرار فوق الجدار وتبقى، و«ارجع إلى حسابك» تصل إليه اللمسة ويفتح الرئيسية', async () => {
  const page = await appPage(device, PKG, 60_000), wait = (ms) => new Promise((r) => setTimeout(r, ms));
  await page.waitForFunction(() => document.querySelector('#home.active'), null, { timeout: 45_000 });
  await page.evaluate(() => (document.querySelector('.page.active [data-act="openDrawer"]') ?? document.querySelector('#home [data-act="openDrawer"]')).click());
  await wait(1200);
  await page.evaluate(() => document.querySelector('.drawer-account-switch').click());
  await wait(1200);
  await page.evaluate(() => [...document.querySelectorAll('.setting')].find((n) => n.textContent.includes('تبديل بين حساباتي')).click());
  await wait(2500); // كان الجدار يصعد بعد جزء من الثانية
  const title = await page.evaluate(reach, '.gate__question'), enter = await page.evaluate(reach, '.gate__enter');
  await page.screenshot({ path: join(OUT, 'switch-account.png') }).catch(() => {});
  if (!title.mine || title.seen < 0.9 || !enter.mine || enter.seen < 0.9) throw new Error('شاشة الحسابات مغطاة: ' + JSON.stringify({ title, enter }));
  await device.shell(`input tap ${Math.round(enter.x * enter.dpr)} ${Math.round(enter.y * enter.dpr)}`);
  await page.waitForFunction(() => document.querySelector('.v35 .page.active') && !document.querySelector('.gate, .eveil'), null, { timeout: 20_000 });
  await wait(800);
  const home = await page.evaluate(reach, '.page.active .icon-btn');
  if (!home.mine) throw new Error('الرئيسية مغطاة بعد الرجوع: ' + JSON.stringify(home));
  return { title, enter, home };
});

await journey('البنر المتوسّع (31 ديسمبر): زر العمل الجديد يُلمس والقلبة جارية، ولا يخفت تحت الإصبع', async () => {
  const page = await appPage(device, PKG, 60_000);
  const r = await page.evaluate(flipThenTouch);
  if (!r.mine || r.opened.join() !== 'ب' || r.least < r.before - 0.02 || r.end < 0.99) throw new Error(JSON.stringify(r));
  return r;
});

// بلاغ المالك (31 ديسمبر 2026): تجمّد التطبيق كله وهو يقرأ والترجمة تعمل. الخيط كان يدور بلا نهاية، فلا تعود evaluate نفسها: المهلة هي الدليل
await journey('الترجمة وفقاعة يقطعها حد صورتين (31 ديسمبر): الرد أبطأ من المهلة، والتطبيق حي طوال الانتظار والجملة تصل للصفحتين', async () => {
  const page = await appPage(device, PKG, 60_000);
  const r = await Promise.race([page.evaluate(slowSeam), new Promise((_, no) => setTimeout(() => no(new Error('التطبيق تجمّد')), 20_000))]);
  if (!r.both || r.longest > 600 || r.beats < 20) throw new Error(JSON.stringify(r));
  return r;
});

// التصاميم الأربعة (31 ديسمبر 2026): كما يراها ويلمسها صاحب الجوال
await journey('مفتاح الإضافة (31 ديسمبر): مقبض لا كلمة، ولمستان تُسمعان', async () => {
  const page = await appPage(device, PKG, 60_000);
  await page.waitForFunction(() => document.querySelector('#home.active'), null, { timeout: 45_000 });
  await page.evaluate(() => [...document.querySelectorAll('.drawer-item')].find((x) => x.textContent.trim().startsWith('الإضافات')).click());
  await page.waitForFunction(() => document.querySelector('#utility.active [data-y-root]'), null, { timeout: 15_000 });
  await page.evaluate(mountAddons, { start: 'stremio', wait: 1500 });
  const a = await page.evaluate(readAddonSwitch, 'Torrentio'), dpr = await page.evaluate(() => devicePixelRatio);
  const tap = () => device.shell(`input tap ${Math.round(a.at[0] * dpr)} ${Math.round(a.at[1] * dpr)}`);
  await tap(); await tap(); await new Promise((r) => setTimeout(r, 4000));
  const b = await page.evaluate(readAddonSwitch, 'Torrentio');
  await page.evaluate(closeAddons);
  if (a.word || !a.seen || b.calls !== 2 || b.on !== a.on) throw new Error(JSON.stringify({ a, b }));
  return { a, b };
});
await journey('إحصائيات المتابعة (31 ديسمبر): الدائرة أول الصفحة، والاختيار لا يفتح صفحة، والباب يفتحها', async () => {
  const page = await appPage(device, PKG, 60_000), wait = (ms) => new Promise((r) => setTimeout(r, ms)), out = {};
  for (const [n, rings] of [[1, 1], [5, 1], [10, 2]]) {
    await page.evaluate(mountStats, n);
    const s = out[n] = await page.evaluate(readStats);
    if (s.rings.length !== rings || s.rings.some((r) => r.margin < 8) || s.rowsInView < Math.min(n, 3) || s.cut.length || s.wide || s.doors.some((d) => d < 44)) throw new Error(JSON.stringify(s));
  }
  const before = await page.evaluate(readStats);
  await page.evaluate(() => [...document.querySelectorAll('#journeyStats .ins-mate')][1].click());
  await wait(900);
  const s = await page.evaluate(readStats);
  if (s.on !== 'سارة' || s.works !== 'أعمال سارة' || s.person || JSON.stringify(s.tops) !== JSON.stringify(before.tops)) throw new Error(JSON.stringify(s));
  await page.evaluate(() => document.querySelector('#journeyStats .ins-door').click());
  await wait(900);
  const p = (await page.evaluate(readStats)).person;
  await page.evaluate(closeStats);
  if (!p?.days || !p.viewers) throw new Error(JSON.stringify(p));
  return out;
});
await journey('التحميلات (31 ديسمبر): تبويبان لا يختلطان، وبطاقة واحدة للأنواع، بلا إطار فارغ', async () => {
  let page = await homePage();
  await page.evaluate(plantDownloads, { cover: 'data:image/svg+xml,%3Csvg xmlns="http://www.w3.org/2000/svg" width="200" height="300"%3E%3Crect width="200" height="300" fill="%233a6"/%3E%3C/svg%3E' });
  await page.reload();
  page = await homePage();
  const r = await page.evaluate(readDownloads);
  await page.evaluate(clearDownloads);
  if (!r.opened || r.queue.rows.length !== 3 || r.queue.cards || r.device.rows || !r.device.cards || r.blank || r.sideways > 0 || new Set(r.queue.rows.map((x) => x.height)).size > 1 || r.queue.rows.some((x) => !x.art || x.more < 40)) throw new Error(JSON.stringify(r));
  return r;
});
await journey('الدخول والخوادم (31 ديسمبر): لا قفزة بين الوجوه، والوجوه قبل رد الخادم، والانضمام سؤال سؤال، والدعوة تُقرأ رمزًا', async () => {
  const page = await appPage(device, PKG, 60_000);
  const still = await page.evaluate(runNoJump);
  await page.evaluate(closeEntryStage);
  const faces = await page.evaluate(runFacesFirst);
  await page.evaluate(closeEntryStage);
  const join = await page.evaluate(runJoinAndInvite);
  await page.evaluate(closeEntryStage);
  if (still.fills.at !== 'خادم آخر' || !/gate__enter/.test(still.fills.hit ?? '') || !(still.fills.tall > 1.5)) throw new Error('زر بلا فعل تحته ترك مكانه فارغًا: ' + JSON.stringify(still.fills));
  if (still.moved.length || !faces.shownMs || faces.shownMs > 1000 || !faces.same) throw new Error(JSON.stringify({ still, faces }));
  if (Object.values(join.asked).includes(false) || join.sendBefore || !join.sendAfter || join.answersAfter || !join.qr) throw new Error(JSON.stringify(join));
  return { still, faces, join };
});

await journey('حركة واحدة في اللحظة (31 ديسمبر): فتح عمل من رئيسية نازلة، والرجوع، والتنقل من الشريط، ولا شيء آخر يتحرك معها', async () => {
  const page = await homePage();
  return oneMotion({ page, pressBack: () => device.shell('input keyevent KEYCODE_BACK') });
});

await journey('بطاقة الكتالوج (2 يناير): اسمها كوري ومصدرها يسمّيها بالإنجليزي وAniList لا يرد: تُفتح بفصولها وبغلافها نفسه، والغلاف لا يركب الاسم', async () => {
  const page = await mangaHome();
  try { return await catalogueJourney({ page, pressBack: () => device.shell('input keyevent KEYCODE_BACK'), shot: (n) => page.screenshot({ path: join(OUT, `${n}.png`) }).catch(() => {}) }); } finally { await page.reload().catch(() => {}); }
});

// المالك، 2 يناير 2027: «بحثت عن مصادر مثل مانجا فاير، مانجا هير ما لقيتها أبدًا». المختلط كان يُخفى كالإباحي، فلا يُثبَّت ما يقوم عليه الإثراء
await journey('المستودع: المصدر المختلط يُعثر عليه ويُثبَّت ووظيفته مكتوبة، والإباحي لا يظهر', async () => {
  const page = await mangaHome();
  try {
    await page.evaluate(() => [...document.querySelectorAll('.drawer-item')].find((x) => x.textContent.trim().startsWith('الإضافات')).click());
    await page.waitForFunction(() => document.querySelector('#utility.active [data-y-root]'), null, { timeout: 15_000 });
    await page.evaluate(mountAddons, { start: 'mihon', tab: 'avail', wait: 1200 });
    const seen = await page.evaluate(searchAvailable, 'zz mixed'); await page.screenshot({ path: join(OUT, 'addons-mixed.png') }).catch(() => {});
    if (seen.rows?.length !== 1 || !/Zz Mixed Fire.*مختلط، للإثراء/.test(seen.rows[0].text) || !seen.rows[0].install) throw new Error(JSON.stringify(seen));
    return seen;
  } finally { await page.evaluate(closeAddons).catch(() => {}); await page.reload().catch(() => {}); }
});

await journey('بحث واحد (2 يناير): الغلاف أجمل أغلفة مصادرك لا غلاف AniList، والعربي بلا وسم، والإنجليزي الآمن معه ووسمه ظاهر ويُفتح بفصوله، والمجهول تحكم فيه صفحته', async () => {
  const page = await mangaHome();
  try { return await searchJourney({ page, shot: (n) => page.screenshot({ path: join(OUT, `${n}.png`) }).catch(() => {}) }); } finally { await page.reload().catch(() => {}); }
});

await journey('فتح عمل بفصوله المحفوظة (31 ديسمبر): يجيب الإصبع، وفصوله معه من أول إطار، ولا يُكتب فيه شيء وهو يتحرك', async () => {
  const page = await mangaHome();
  return openFast({ page, pressBack: () => device.shell('input keyevent KEYCODE_BACK') });
});

await journey('ما ظهر لا يغيب ثم يعود (31 ديسمبر): فتح عمل في كل قسم، وما وصل بعده لا يرمش ما رأيته', async () => {
  const page = await homePage();
  const openSection = async (id) => {
    if (!(await page.evaluate(() => Boolean(document.querySelector('#home.active'))))) { await device.shell('input keyevent KEYCODE_BACK'); await page.waitForFunction(() => document.querySelector('#home.active'), null, { timeout: 10_000 }); await page.waitForTimeout(900); }
    if ((await page.evaluate(() => document.querySelector('.v35').dataset.section)) === id) return;
    await page.evaluate(() => document.getElementById('sectionSwitch').click()); await page.waitForTimeout(700);
    await page.evaluate((x) => document.querySelector(`#secOpt-${x}`).click(), id); await page.waitForTimeout(2200);
  };
  return staysSeen({ page, openSection, sections: [['manga', '#homeSections .work-card'], ['anime', '#animeHome [data-shelf="cover"] > *'], ['cinema', '#cinemaHome .cn-poster']] });
});

await journey('الغلاف بنرًا (31 ديسمبر): عمل بلا بنر رسمي غلافه حاد بعرض الشاشة ورأسه ظاهر بلا ضباب، ومن له بنر يُرى بنره', () => coverBand({ home: mangaHome }));

await journey('«المشهد» (31 ديسمبر): بنر رئيسية المانجا فيه صورة حادة دائمًا، بنر العمل أو غلافه، لا سواد ولا ضباب', () => sceneBand({ home: mangaHome }));

await journey('قائمة طويلة (31 ديسمبر): «كل الأعمال» من الجهاز فورًا، والستار مع اللمسة، والرجوع إلى 300 بطاقة بلا تجمّد وإلى موضعه، وما في سجل العري لا يُرى', async () => {
  const page = await mangaHome();
  return longList({ page, pressBack: () => device.shell('input keyevent KEYCODE_BACK') });
});

await journey('خيط الواجهة حر (31 ديسمبر): صفحة تفتحها إضافة وتشغل المعالج 3 ثوانٍ لا تحبس زرًا في التطبيق', async () => {
  // من أي شاشة: خيط الواجهة واحد لها كلها، والجهاز 36 يبدأ من الترحيب بلا رحلة قبلها تدخله
  const page = await appPage(device, PKG, 60_000);
  await page.waitForTimeout(3000);
  const apart = await page.evaluate(whileBusy, true), shared = await page.evaluate(whileBusy, false);
  // متصفح لا يدعم الملفات (صورة أندرويد 34): لا عزل فيه، والحكم على جهاز 36 (apk-journeys.yml: apart)
  if (process.env.JOURNEY_PART === 'apart' && !apart.profiles) throw new Error('هذا الجهاز لا يدعم عزل الملفات، فلا يثبت شيئًا');
  if (apart.profiles && apart.held > 700) throw new Error(`صفحة الإضافة حبست الواجهة: ${JSON.stringify({ apart, shared })}`);
  // القياس نفسه يرى الحبس حين يقع: الصفحة نفسها بلا عزل
  if (apart.profiles && shared.held < 1200) throw new Error(`المقياس لا يرى الحبس: ${JSON.stringify({ apart, shared })}`);
  return { apart, shared };
});

await journey('القائمة ترتاح والمستخدم داخل عمل (31 ديسمبر): المصادر ترد ولا بطاقة تتغير خلفه، ويجد كل ما وصل حين يرجع', async () => {
  const page = await mangaHome();
  const r = await page.evaluate(listAtRest);
  if (r.during.answered < 4) throw new Error(`لم ترد مصادر أثناء العمل فلا يُحكم: ${JSON.stringify(r)}`);
  if (r.during.changed) throw new Error(`القائمة بُنيت والمستخدم داخل عمل: ${JSON.stringify(r)}`);
  if (r.back.page !== 'collection' || r.all < 300) throw new Error(`ما وصل ضاع: ${JSON.stringify(r)}`);
  return r;
});

await journey('خريطة الرجوع (30 ديسمبر): زر الجهاز خطوة واحدة إلى الشاشة نفسها بتبويبها وتمريرها وعقدها، وقائمة «المزيد» وشرح القفل يُغلقان وحدهما، وتبويبات الملف تبقي أغلفتها', async () => {
  const page = await homePage();
  return backJourney({ page, pressBack: () => device.shell('input keyevent KEYCODE_BACK') });
});

await journey('مساحة ممتلئة (31 ديسمبر): ما تعلّمه التطبيق ينتقل كاملًا إلى القاعدة الكبيرة عند الإقلاع، والإعداد الذي كان يُرفض يُحفظ ويبقى بعد إعادة التشغيل', async () => {
  const start = async () => {
    // كما يفعل المستخدم: يخرج للشاشة الرئيسية ثم يُغلق. WebView يكتب التخزين حين يغيب التطبيق
    await device.shell('input keyevent KEYCODE_HOME'); await new Promise((r) => setTimeout(r, 3000));
    await device.shell(`am force-stop ${PKG}`);
    await device.shell(`am start -W -n ${PKG}/com.vantara.app.MainActivity`);
    const page = await appPage(device, PKG, 60_000);
    await page.waitForFunction(() => document.readyState === 'complete', null, { timeout: 45_000 });
    return page;
  };
  const full = await (await appPage(device, PKG, 60_000)).evaluate(fillStorage);
  if (!full.refused) throw new Error('المساحة لم تمتلئ، فلا يثبت شيء: ' + JSON.stringify(full));
  let page = await start();
  const moved = await page.evaluate(readAfterMove, { save: true });
  if (moved.movedMs == null || moved.first !== 'Journey 0' || moved.last !== 'Journey 2499' || moved.fill !== full.fill) throw new Error('النقل ناقص: ' + JSON.stringify({ full, moved }));
  if (!moved.saved || moved.skip !== 45 || moved.warned) throw new Error('الإعداد لم يُحفظ بعد النقل: ' + JSON.stringify(moved));
  page = await start();
  const again = await page.evaluate(readAfterMove, { save: false });
  if (again.skip !== 45 || again.last !== 'Journey 2499') throw new Error('لم يبقَ بعد إعادة التشغيل: ' + JSON.stringify(again));
  await page.evaluate(emptyStorage);
  return { full, moved, again };
});

await journey('الخاص المشفّر (1 يناير): رسالة بالإصبع تصل مقروءة للطرفين ولا نص على الخادم، والمفتاح باقٍ بعد إعادة الفتح، وجهاز جديد يستعيدها بالرقم السري', async () => {
  const page = await appPage(device, PKG, 60_000);
  const steps = {}, fail = (why) => { throw new Error(`${why}: ${JSON.stringify(steps)}`); };
  const wait = (ms) => new Promise((r) => setTimeout(r, ms)), look = () => page.evaluate(readSealed);
  // شريط الحالة يُقاس قبل لوحة المفاتيح: بعدها يشمل ارتفاعها، فتقع اللمسة تحت الزر (كما في رحلة الأصدقاء)
  let inset = null;
  const tap = async (at, v) => { inset ??= v.inset; await device.shell(`input tap ${Math.round(at.x * v.dpr)} ${Math.round((at.y + inset) * v.dpr)}`); await wait(1300); };
  const type = async (at, v, text) => { await tap(at, v); await device.shell(`input text ${text}`); await wait(900); };
  const until = async (ok, ms = 20_000) => { const end = Date.now() + ms; let v = await look(); while (!ok(v) && Date.now() < end) { await wait(300); v = await look(); } return v; };
  try {
    const start = steps.start = await page.evaluate(mountSealed, {});
    if (start.mine !== 'ready' || start.sara !== 'ready') fail('التشفير لا يعمل في هذا الـWebView');
    let v = await look(); await tap(v.row, v);
    v = await until((x) => x.fields.length); await type(v.fields[0], v, 'hello'); v = await look(); await tap(v.send, v);
    // «شافها» (المالك، 2 يناير 2027): لا وجه قبل أن تقرأ، ثم وجهها تحت الكلمة نفسها، وضغطته تقول متى
    v = steps.unread = await until((x) => x.said.includes('hello')); if (v.faces.length) fail('وجه تحت رسالة لم تُقرأ');
    await page.evaluate(saraReads);
    v = steps.read = await until((x) => x.faces.length); if (v.faces.length !== 1 || v.faces[0].under !== 'hello' || v.faces[0].n !== 1) fail('وجه من قرأ ليس تحت رسالته');
    await page.screenshot({ path: join(OUT, 'sealed-seen.png') }).catch(() => {});
    await tap(v.faces[0].at, v); v = steps.when = await until((x) => x.readers.length); if (!/^سارة.*اليوم .*\d+:\d\d/.test(v.readers[0] ?? '')) fail('الورقة لا تقول متى قرأتها');
    await page.evaluate(() => { document.querySelector('#sealedStage #ssSheet').hidden = true; });
    // الفريم: صورة من أرسله نفسها، بلا مصدر ولا انتظار، وفي الخاص وحده
    const frame = steps.frame = await page.evaluate(saraSendsFrame);
    await page.screenshot({ path: join(OUT, 'sealed-frame.png') }).catch(() => {});
    const near = (a, b) => a.every((x, i) => Math.abs(x - b[i]) < 40);
    if (!frame.shown || frame.width !== 1280 || ![[179, 32, 42], [31, 111, 84], [29, 79, 145], [201, 138, 27]].every((c, i) => near(frame.colors[i], c))) fail('الفريم ليس الصورة التي أُرسلت');
    if (/يتجهز|رشّح/.test(frame.words) || frame.legacy) fail('الفريم يقول ما ليس فيه أو مر بالمجلس');
    steps.sara = await page.evaluate(saraSays, 'وصلتني رسالتك');
    v = steps.talk = await until((x) => x.said.includes('وصلتني رسالتك'));
    await page.screenshot({ path: join(OUT, 'sealed-talk.png') }).catch(() => {});
    if (steps.sara.join() !== 'hello' || !v.said.includes('hello') || !v.said.includes('وصلتني رسالتك')) fail('الرسالتان لم تصلا مقروءتين للطرفين');
    if (!/مشفّرة بين الطرفين/.test(v.line ?? '') || /hello|وصلتني/.test(v.plain)) fail('سطر التشفير غائب أو النص ظاهر للخادم');
    await device.shell('input keyevent 4'); await wait(700);
    // إعادة فتح التطبيق على الجهاز نفسه: المفتاح من IndexedDB
    steps.again = await page.evaluate(mountSealed, {}); v = await look(); await tap(v.row, v);
    v = steps.reopened = await until((x) => x.said.includes('وصلتني رسالتك'));
    if (v.status !== 'ready' || !v.said.includes('hello')) fail('إعادة الفتح أضاعت المفتاح');
    await page.evaluate(() => window.__sealed.chat.setPin('vantara-730'));
    // جهاز جديد: مقفل، رقم خطأ، ثم الصحيح
    steps.fresh = await page.evaluate(mountSealed, { fresh: true }); v = await look(); await tap(v.row, v);
    v = steps.locked = await until((x) => x.locked);
    await page.screenshot({ path: join(OUT, 'sealed-locked.png') }).catch(() => {});
    if (!v.locked || v.said.length || !v.open) fail('الجهاز الجديد لا يقول إن الرسائل مقفلة');
    await type(v.fields[0], v, 'vantara-731'); v = await look(); await tap(v.open, v);
    v = steps.wrong = await until((x) => x.note); if (!/بقي لك/.test(v.note ?? '')) fail('الرقم الخطأ لا يقول ما بقي');
    await page.evaluate(() => { document.querySelector('#sealedStage .sl-field input').value = ''; });
    v = await look(); await type(v.fields[0], v, 'vantara-730'); v = await look(); const at = Date.now(); await tap(v.open, v);
    v = steps.back = await until((x) => x.said.includes('hello'), 25_000); steps.unlockMs = Date.now() - at;
    await page.screenshot({ path: join(OUT, 'sealed-back.png') }).catch(() => {});
    if (v.status !== 'ready' || !v.said.includes('وصلتني رسالتك')) fail('الرقم الصحيح لم يعد الرسائل');
  } finally { await page.evaluate(unmountSealed).catch(() => {}); }
  return steps;
});

await journey('قراءة معًا (1 يناير): المضيف يظهر لأصدقائه يقرأ وإن لم يمرّر، ومن دخلا في لحظة واحدة يُقرأ اسماهما', async () => {
  const page = await appPage(device, PKG, 60_000);
  try {
    await page.evaluate(mountRoom);
    await new Promise((r) => setTimeout(r, 700));
    const seen = await page.evaluate(readRoom);
    await page.screenshot({ path: join(OUT, 'room-read.png') }).catch(() => {});
    if (seen.host?.state !== 'playing' || seen.host.pos !== 2) throw new Error('أصدقاء المضيف لا يرونه يقرأ: ' + JSON.stringify(seen));
    const [first, second] = seen.pops;
    if (seen.pops.length !== 2 || first.bottom > second.top || seen.pops.some((x) => x.opacity < 0.9 || x.left < 0 || x.right > seen.width)) throw new Error('اسما الداخلين لا يُقرآن معًا: ' + JSON.stringify(seen));
    return seen;
  } finally { await page.evaluate(unmountRoom).catch(() => {}); }
});

await journey('فيه تحديث (1 يناير): علامة «!» ظاهرة على «الإعدادات» ثم «المساعدة» ثم سطر التحديث برقمه، وتختفي وحدها بعده', async () => {
  const page = await homePage(), steps = {}, wait = (ms) => page.waitForTimeout(ms);
  const seen = (sel) => page.evaluate(({ sel, src }) => { const visible = eval(src), n = [...document.querySelectorAll(sel)].find((x) => x.checkVisibility()); return n ? { on: Boolean(visible(n)), text: n.parentElement.innerText.replace(/\s+/g, ' ').slice(0, 60) } : null; }, { sel, src: `(${VISIBLE_FN})` });
  const press = (sel) => page.evaluate((sel) => { const n = [...document.querySelectorAll(sel)].find((x) => x.checkVisibility()); n?.scrollIntoView({ block: 'center' }); n?.click(); }, sel);
  try {
    steps.known = await page.evaluate(async () => { const m = window.__mark = await import('/lib/update-mark.js'); m.noteUpdate('99.0.0'); return m.pendingUpdate(); });
    await press('.page.active [data-act="openDrawer"]'); await wait(1200);
    steps.drawer = await seen('.drawer-item[data-key="settings"] .up-mark');
    await page.screenshot({ path: join(OUT, 'update-drawer.png') }).catch(() => {});
    await press('.drawer-item[data-key="settings"]'); await wait(1500);
    await page.evaluate(() => document.querySelector('.sg-row[data-cat="about"]')?.scrollIntoView({ block: 'center' })); await wait(400);
    steps.settings = await seen('.sg-row[data-cat="about"] .up-mark');
    await press('.sg-row[data-cat="about"]'); await wait(1500);
    steps.row = await seen('.setting .up-mark');
    await page.screenshot({ path: join(OUT, 'update-row.png') }).catch(() => {});
    if (![steps.drawer, steps.settings, steps.row].every((x) => x?.on) || !/99\.0\.0/.test(steps.row.text)) throw new Error('العلامة لا تُرى في طريقها: ' + JSON.stringify(steps));
    await page.evaluate(() => window.__mark.noteUpdate(null)); await wait(300);
    steps.left = await page.evaluate(() => document.querySelectorAll('.drawer-item .up-mark').length);
    if (steps.left) throw new Error('العلامة باقية بعد التحديث: ' + JSON.stringify(steps));
    return steps;
    // وترجع إلى الرئيسية: الرحلة التالية تقارن الشاشة التي تركتها
  } finally { await page.evaluate(() => window.__mark?.noteUpdate(null)).catch(() => {}); await homePage().catch(() => {}); }
});

await journey('وضع أول زائر (1 يناير): التطبيق كأنه حُمّل الآن بمعرّف جهاز آخر، وكل فتح من الصفر، والرجوع يجد نسختك كما تركتها', async () => {
  const at = async () => { const page = await appPage(device, PKG, 60_000); await page.waitForFunction(() => document.readyState === 'complete' && document.querySelector('#root')?.firstElementChild, null, { timeout: 45_000 }); await new Promise((r) => setTimeout(r, 2500)); return page; };
  // ما يراه الشخص وما يحمله الجهاز: الشاشة، وأثر تركته أنا في التخزين، وهوية الجهاز عند أندرويد، وملف أصلي خارج المتصفح
  const look = (page) => page.evaluate(async () => { const S = Capacitor.Plugins.SystemUi, mark = document.querySelector('.visitor-mark'), r = mark?.getBoundingClientRect(), id = await S.deviceId(); return { trace: localStorage.getItem('journey.visitor'), keys: Object.keys(localStorage).length, id: id.identifier, shared: Boolean(id.shared), active: (await S.visitor({})).active, mark: Boolean(r && r.width >= 44 && document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)?.closest('.visitor-mark')), home: Boolean(document.querySelector('#home.active')), welcome: /ادخل مع أصحابك/.test(document.body.innerText) }; });
  let page = await at();
  await page.evaluate(() => localStorage.setItem('journey.visitor', 'mine'));
  const mine = await look(page);
  // WebView يكتب التخزين حين يغيب التطبيق: كما يخرج المستخدم قبل أن يُعاد فتحه
  await device.shell('input keyevent HOME'); await new Promise((r) => setTimeout(r, 2000)); await device.shell(`am start -W -n ${PKG}/com.vantara.app.MainActivity`); page = await at();
  await page.evaluate(() => { void Capacitor.Plugins.SystemUi.visitor({ on: true }); }).catch(() => {}); await new Promise((r) => setTimeout(r, 4000));
  // شاشة الترحيب تظهر حين يكتمل عالمها: يُنتظر ما يراه الشخص، لا عدد ثوانٍ
  const greeted = (page) => page.waitForFunction(() => /ادخل مع أصحابك/.test(document.body.innerText), null, { timeout: 30_000 }).catch(() => {});
  page = await at(); await greeted(page); const first = await look(page);
  await page.evaluate(() => localStorage.setItem('journey.visitor', 'guest'));
  await device.shell('input keyevent HOME'); await new Promise((r) => setTimeout(r, 2000)); await device.shell(`am force-stop ${PKG}`); await device.shell(`am start -W -n ${PKG}/com.vantara.app.MainActivity`);
  page = await at(); await greeted(page); const second = await look(page);
  // الرجوع من العلامة نفسها: لمسة تفتحها، ولمسة ترجع
  await page.evaluate(() => document.querySelector('.visitor-mark')?.click()); await new Promise((r) => setTimeout(r, 400));
  await page.evaluate(() => { document.querySelector('.visitor-mark')?.click(); }).catch(() => {}); await new Promise((r) => setTimeout(r, 4000));
  page = await at(); const back = await look(page), all = JSON.stringify({ mine, first, second, back });
  await page.evaluate(() => localStorage.removeItem('journey.visitor'));
  if (!first.active || !first.mark || !first.welcome || first.trace !== null || first.id === mine.id || first.shared) throw new Error(`الزائر لم يبدأ من الصفر: ${all}`);
  if (second.trace !== null || !second.welcome || second.id === first.id) throw new Error(`الفتح الثاني لم يبدأ من الصفر: ${all}`);
  if (back.active || back.mark || back.trace !== 'mine' || back.id !== mine.id || back.home !== mine.home || back.keys < mine.keys) throw new Error(`نسخة صاحب الجهاز تغيّرت: ${all}`);
  return { mine, first, second, back };
});

await journey('نسخة الحساب (1 يناير): حساب كبير يُنسخ إلى ملف أندرويد ويُقرأ كما هو، ولا رسالة منه توقف خيط اللمس كما كانت توقفه رسالة واحدة', async () => {
  const page = await appPage(device, PKG, 60_000); // لا تحتاج حسابًا: تعمل وحدها من شاشة الترحيب كذلك
  const r = await page.evaluate(copyAccount);
  if (!r.real.same || !r.big.same) throw new Error(`النسخة ليست السجل: ${JSON.stringify(r)}`);
  if (r.big.whole.middle < 32) throw new Error(`الرسالة الواحدة لم توقف الخيط هنا، فلا يثبت شيء: ${JSON.stringify(r)}`);
  if (r.big.parts.middle > r.big.whole.middle / 3) throw new Error(`النسخة ما زالت توقف خيط اللمس: ${JSON.stringify(r)}`);
  return r;
});

await journey('بنر الرئيسية والسحب (1 يناير): ست سحبات حقيقية ولا مرة تُفصل حركة البنر عن التمرير وتُعاد', async () => {
  const page = await homePage();
  await page.evaluate(watchHero);
  const size = /(\d+)x(\d+)/.exec(await device.shell('wm size')), w = Number(size[1]), h = Number(size[2]);
  for (const up of [true, true, true, false, false, true]) { await device.shell(`input swipe ${w * 0.5 | 0} ${h * (up ? 0.75 : 0.35) | 0} ${w * 0.5 | 0} ${h * (up ? 0.35 : 0.75) | 0} 160`); await new Promise((r) => setTimeout(r, 700)); }
  const r = await page.evaluate(readHero);
  if (r.lifts < 4 || r.far < 200) throw new Error(`السحبات لم تصل إلى الصفحة: ${JSON.stringify(r)}`);
  if (r.cut) throw new Error(`حركة البنر فُصلت ${r.cut} مرة: ${JSON.stringify(r)}`);
  return r;
});

writeFileSync(join(OUT, 'results.json'), JSON.stringify(results, null, 2));
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} رحلة نجحت`);
process.exit(failed.length ? 1 : 0);
