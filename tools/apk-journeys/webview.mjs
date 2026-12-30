/**
 * صفحة التطبيق داخل WebView، برقم عمليته نفسها. `device.webView({ pkg })` في Playwright يعرف الحزمة من آخر سطر في
 * `ps -A | grep <pid>`، فرقم مشابه في أي عمود (أو grep نفسه) يعطي اسمًا آخر، ويُحفظ حتى يُعاد تشغيل التطبيق.
 */
export async function appPage(device, pkg, timeout = 60_000) {
  const end = Date.now() + timeout;
  let last = 'التطبيق لم يعمل';
  let absent = Date.now(), again = false;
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
      try { return await (await device.webView({ socketName: `webview_devtools_remote_${pid}` }, { timeout: Math.min(5_000, Math.max(1, end - Date.now())) })).page(); } catch (error) { last = String(error?.message ?? error); }
    }
    await new Promise((resolve) => { setTimeout(resolve, 250); });
  }
  throw new Error(`لا صفحة للتطبيق خلال ${timeout}ms: ${last}`);
}
