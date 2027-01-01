/**
 * مشاهدة ماتت الواجهة خلفها (30 ديسمبر 2026): أندرويد يحفظ آخر موضع لكل حلقة في files/watch-points.json، والواجهة تأخذه حين
 * تقوم وتقرّه. تُزرع نقطة في السجل الحقيقي (نسخة Debug: run-as) كما يكتبها WatchJournal.kt، ويُعاد تشغيل التطبيق، ثم يُحكم
 * بما حُفظ في الواجهة وبالملف نفسه بعد الإقرار. لا تثبت قتل محرك الرسم نفسه أثناء فيديو حقيقي.
 */
import { appPage } from './webview.mjs';

/** التطبيق بحساب على هذا الجهاز وحده، محفوظ على قرصه والتطبيق موقوف. يُرجع معرّف الحساب. */
export async function enterJourney({ device, pkg }) {
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const start = async () => { await device.shell(`am start -W -n ${pkg}/com.vantara.app.MainActivity`); const page = await appPage(device, pkg, 60_000); await page.waitForFunction(() => document.readyState === 'complete', null, { timeout: 45_000 }); return page; };
  const page = await start();
  const userId = await page.evaluate(async () => {
    const { createLocalAccount, setResidency, RESIDENCY_MODES } = await import('/lib/residency.js');
    const out = createLocalAccount({ displayName: 'Journey' });
    if (!out.ok) throw new Error(out.error);
    localStorage.setItem('vantara.choose.v1', 'done'); // اختار مظهره من قبل: «اختر فانتاراك» لها رحلتها
    setResidency({ mode: RESIDENCY_MODES.LOCAL_ACCOUNT, serverId: null, accountId: out.account.userId });
    return out.account.userId;
  });
  // الحساب يصل قرص الجهاز قبل الإيقاف. WebView يؤخر كتابة localStorage حتى خمس ثوانٍ بعد كتابة قبلها، وانتظار ثابت (1.5ث) كفى مرة وخان حين
  // أُعيدت الرحلة على جهاز كتب للتو (31 ديسمبر 2026): أقلع التطبيق بالحساب السابق فبقيت النقطة في مكانها
  const onDisk = async () => String(await device.shell(`run-as ${pkg} sh -c 'grep -l "${userId.split(':').at(-1)}" "app_webview/Default/Local Storage/leveldb/"* 2>/dev/null'`)).trim() !== '';
  for (let i = 0; i < 30 && !(await onDisk()); i += 1) await wait(500);
  await wait(1500);
  await device.shell(`am force-stop ${pkg}`);
  return userId;
}

export async function recoverWatchJourney({ device, pkg }) {
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const start = async () => { await device.shell(`am start -W -n ${pkg}/com.vantara.app.MainActivity`); const page = await appPage(device, pkg, 60_000); await page.waitForFunction(() => document.readyState === 'complete', null, { timeout: 45_000 }); return page; };
  const userId = await enterJourney({ device, pkg });
  const point = { userId, section: 'anime', animeId: '21', title: 'Journey Anime', poster: null, episode: 5, positionMs: 600_000, durationMs: 1_440_000, watchedRatio: 0.42, at: Date.now() - 60_000 };
  const encoded = Buffer.from(JSON.stringify([point])).toString('base64');
  await device.shell(`run-as ${pkg} sh -c 'echo ${encoded} | base64 -d > files/watch-points.json'`);
  const page = await start();
  const key = `vantara.anime.watch.v2.user.${encodeURIComponent(userId)}`;
  await page.waitForFunction((k) => localStorage.getItem(k) !== null, key, { timeout: 30_000 }).catch(() => {});
  const saved = await page.evaluate((k) => JSON.parse(localStorage.getItem(k) ?? '{}')[21] ?? null, key);
  await wait(1000);
  const left = String(await device.shell(`run-as ${pkg} cat files/watch-points.json`)).trim();
  if (saved?.episode !== 5 || saved.episodes?.[5]?.position !== 600_000) throw new Error('موضع التوقف لم يُسترجع: ' + JSON.stringify(saved));
  if (left !== '[]') throw new Error('السجل الأصلي لم يُقرّ: ' + left.slice(0, 200));
  return { position: saved.episodes[5].position };
}
