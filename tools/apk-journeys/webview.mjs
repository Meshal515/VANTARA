/**
 * صفحة التطبيق داخل WebView، برقم عمليته نفسها. `device.webView({ pkg })` في Playwright يعرف الحزمة من آخر سطر في
 * `ps -A | grep <pid>`، فرقم مشابه في أي عمود (أو grep نفسه) يعطي اسمًا آخر، ويُحفظ حتى يُعاد تشغيل التطبيق.
 */
const area = (page) => page.evaluate(() => innerWidth * innerHeight).catch(() => 0);
/**
 * الصفحة التي يراها المستخدم من صفحات عملية التطبيق: أكبرها. الأولى في القائمة قد تكون نسخة بلا نافذة (مقاسها صفر) والتطبيق ظاهر كاملًا على
 * الشاشة، فتسقط كل رحلة بعدها وهو سليم (1 يناير 2027: تسع رحلات بـ`screen: 0`، وصورة الجهاز فيها الترحيب كله).
 */
export async function seenPage(first) {
  const all = [first, ...(first.context?.().pages?.() ?? [])].filter((p, i, list) => list.indexOf(p) === i);
  // إضافة مانجا تفتح صفحة ويب مخفية لنفسها في العملية نفسها، ومقاسها قد يكون الأكبر: أُمسكت بدل التطبيق ثم أُغلقت (1 يناير 2027)
  const own = all.filter((p) => String(p.url?.() ?? '').startsWith('https://localhost')), pages = own.length ? own : all;
  const sizes = await Promise.all(pages.map(area)), best = sizes.indexOf(Math.max(...sizes));
  if (pages.length > 1 && best > 0) console.log(`  ${pages.length} صفحات في عملية التطبيق، والظاهرة رقم ${best + 1}`);
  return { page: pages[best], size: sizes[best] };
}
export async function appPage(device, pkg, timeout = 60_000) {
  const end = Date.now() + timeout;
  let last = 'التطبيق لم يعمل';
  let absent = Date.now(), again = false, blind = 0, fresh = false;
  while (Date.now() < end) {
    const pid = (await device.shell(`pidof ${pkg}`)).toString().trim().split(/\s+/)[0];
    if (pid) absent = Date.now();
    else if (!again && Date.now() - absent > 12_000) {
      // لا عملية للتطبيق بعد الفتح: انهياره عطل يُسقط الرحلة بسببه. وفتح لم يصل للنظام (المحاكي مشغول بعد إيقافه) يُعاد مرة ويُكتب
      const crash = (await device.shell(`logcat -b crash -d -t 200 | grep -A12 'Process: ${pkg}'`).catch(() => '')).toString().trim();
      if (crash) throw new Error(`التطبيق انهار عند الفتح: ${crash.slice(0, 900)}`);
      again = true;
      console.log(`  الفتح لم يصل، أُعيد: ${(await device.shell(`am start -W -n ${pkg}/com.vantara.app.MainActivity`)).toString().trim().replace(/\s+/g, ' ').slice(0, 300)}`);
    }
    if (pid) {
      try {
        const found = await seenPage(await (await device.webView({ socketName: `webview_devtools_remote_${pid}` }, { timeout: Math.min(5_000, Math.max(1, end - Date.now())) })).page());
        // بلا نافذة عند الفتح لحظة عادية. فإن طالت تُفتح من جديد مرة ويُكتب، ثم تُسلَّم كما هي فتسقط الرحلة بسببها
        if (found.size > 0 || fresh || end - Date.now() < 3_000) return found.page;
        blind ||= Date.now();
        last = 'صفحة التطبيق بلا نافذة';
        if (Date.now() - blind > 12_000) {
          fresh = true;
          console.log('  أداة الفحص لا ترى إلا صفحة بلا نافذة، يُفتح التطبيق من جديد');
          await device.shell(`am force-stop ${pkg}`);
          await device.shell(`am start -W -n ${pkg}/com.vantara.app.MainActivity`);
        }
      } catch (error) { last = String(error?.message ?? error); }
    }
    await new Promise((resolve) => { setTimeout(resolve, 250); });
  }
  throw new Error(`لا صفحة للتطبيق خلال ${timeout}ms: ${last}`);
}
