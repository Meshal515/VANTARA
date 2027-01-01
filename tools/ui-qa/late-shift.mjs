// ما الذي ينزاح في صفحة العمل حين تصل تفاصيله بعد أن دخلت؟ (المالك، 1 يناير 2027: «أهم شيء بلا أي قفزة»)
//   node tools/ui-qa/late-shift.mjs <core|platform|card|screen|episode|current|premiere|poster|marquee|series> <anime|cinema>
// يفتح عملًا والشبكة تتأخر 0.7 ثانية، ويقيس كل ما على الشاشة بعد الدخول وبعد الوصول، ويطبع ما تغيّر موضعه. ما يُبنى تحت المحجوز ينمو
// للأسفل ولا يُعدّ. السبب دائمًا مكان محجوز أقصر من محتواه: يُحجز بارتفاع السطر نفسه (`1lh`) لا برقم قريب منه.
// Chromium لا يثبت WebView أندرويد.
import { launch, sleep } from './rig.mjs';
const [look = 'platform', section = 'anime'] = process.argv.slice(2);
const h = await launch({ section, appearance: { style: { [section]: look } }, imageDelay: 0, mangaDelay: 200 });
await h.page.route(/anilist|cinemeta|strem\.io/, async (route) => { await sleep(700); return route.fallback(); });
await sleep(1000);
const places = () => h.page.evaluate((id) => {
  const out = {};
  for (const n of document.getElementById(id).querySelectorAll('*')) {
    const r = n.getBoundingClientRect();
    if (!r.height || r.top > innerHeight || n.closest('svg, .aw-menu')) continue;
    const name = `${n.tagName.toLowerCase()}.${String(n.className?.baseVal ?? n.className).split(' ').slice(0, 2).join('.')}`;
    let key = name, i = 1;
    while (key in out) key = `${name}#${i += 1}`;
    out[key] = Math.round(r.top * 10) / 10;
  }
  return out;
}, section);
await h.page.evaluate((kind) => window.__open(kind), section === 'cinema' ? 'series' : section);
await sleep(620);
const before = await places();
await sleep(1500);
const after = await places();
const moved = Object.keys(after).filter((k) => k in before && !/^(b|i|span|small|div)\.$/.test(k) && Math.abs(before[k] - after[k]) > 0.5);
for (const k of moved) console.log(`${k}: ${before[k]} ← ${after[k]}`);
console.log(moved.length ? `${section}/${look}: ${moved.length} انزاح` : `${section}/${look}: لا شيء ينزاح`);
process.exit(moved.length ? 1 : 0);
