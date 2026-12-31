/**
 * خدمات جوجل تحدّث نفسها على المحاكي فيغلق النظام من يتصل بها: ليس حال التطبيق. الدليل من سجل النظام لا من التخمين، والإعادة بعد أن
 * يهدأ الجهاز. للرحلات (run.mjs) وفحص ترقية Stable.
 */
export async function killedWithGoogle(device, pkg, started) {
  const line = (await device.shell(`logcat -d -v epoch -s ActivityManager | grep 'Killing .*:${pkg}/' | grep 'dying proc com.google' | tail -1`).catch(() => '')).toString().trim();
  return Boolean(line) && Number(line.split('.')[0]) * 1000 >= started - 2000;
}
/** الإعادة تقيس التطبيق، لا التحديث وهو يأكل المعالج. ننتظر نصف المعالج فارغًا، وأقصاها دقيقة. */
export async function calm(device) {
  const read = async () => { const n = (await device.shell('head -1 /proc/stat')).toString().trim().split(/\s+/).slice(1).map(Number); return { idle: n[3] + n[4], all: n.reduce((a, b) => a + b, 0) }; };
  const started = Date.now();
  for (let quiet = 0; quiet < 2 && Date.now() - started < 60_000;) {
    const a = await read(); await new Promise((r) => setTimeout(r, 2000)); const b = await read();
    quiet = (b.idle - a.idle) / Math.max(1, b.all - a.all) >= 0.5 ? quiet + 1 : 0;
  }
  console.log(`  هدأ الجهاز بعد ${Math.round((Date.now() - started) / 1000)}ث`);
}
