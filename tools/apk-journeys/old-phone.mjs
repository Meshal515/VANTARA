/**
 * جوال قديم (أندرويد 11 وعارضه Chromium 83): التطبيق يُثبَّت ويُفتح على صفحة التحديث لا على واجهة مكسورة، وزرها يخرج إلى
 * المتجر، و«على أي حال» لا تظهر على عارض لا يقرأ الواجهة. يُشغَّل من apk-journeys.yml بـapi أقدم من 33.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { appPage } from './webview.mjs';
import { VISIBLE_FN } from './visible.mjs';

const PKG = 'com.vantara.app.debug';
const OUT = process.env.APK_JOURNEYS_OUT || 'apk-journeys-evidence';
const { _android: android } = await import(process.env.VANTARA_PLAYWRIGHT_MODULE || 'playwright');
mkdirSync(OUT, { recursive: true });
const [device] = await android.devices();
const shell = async (c) => (await device.shell(c)).toString();
await device.installApk(process.env.APK);
const abis = (await shell('getprop ro.product.cpu.abilist')).trim();
const installed = /primaryCpuAbi=(\S+)/.exec(await shell(`dumpsys package ${PKG}`))?.[1] ?? null;
if (!abis.includes('64') && installed !== 'armeabi-v7a') throw new Error(`جهاز 32 بت (${abis}) والنسخة ثُبتت عليه بـ${installed}`);
await shell(`am start -W -n ${PKG}/com.vantara.app.MainActivity`);
const page = await appPage(device, PKG, 60_000);
const version = Number(/Chrome\/(\d+)/.exec(await page.evaluate(() => navigator.userAgent))?.[1]);
await page.waitForFunction(`(${VISIBLE_FN})(document.getElementById('go'))`, null, { timeout: 30_000 });
const seen = await page.evaluate(() => ({ path: location.pathname, title: document.getElementById('title').textContent, ver: document.getElementById('ver').textContent, href: document.getElementById('go').getAttribute('href') }));
await device.screenshot({ path: join(OUT, 'old-phone.png') });
if (version >= 111) throw new Error(`عارض هذا المحاكي ${version}: ليس جهازًا قديمًا`);
if (seen.path !== '/old-webview.html' || !seen.ver.includes(String(version)) || !seen.href.startsWith('market://')) throw new Error(JSON.stringify(seen));
// «على أي حال» لا تظهر على عارض لا يقرأ الواجهة: الضغط عليها كان يفتح شاشة فارغة
const anyway = await page.evaluate(`(${VISIBLE_FN})(document.getElementById('any'))`);
if (version < 100 && anyway) throw new Error(`عارض ${version} يُعرض عليه باب إلى شاشة فارغة`);
writeFileSync(join(OUT, 'results.json'), JSON.stringify({ abis, installed, version, seen, anyway }, null, 2));
console.log(`✓ جوال قديم (${abis}، ثُبتت بـ${installed}): عارضه ${version}، ورأى «${seen.title}». «على أي حال» ظاهرة: ${anyway}`);
await device.close();
