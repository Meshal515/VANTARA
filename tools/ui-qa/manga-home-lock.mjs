// رئيسية المانجا على الجوال مقفلة (المالك: «الجوال لا تلمسها نهائيًا»): الصفحة نفسها بأوراق أسلوب مرجع قديم ثم الحالية، بلا إعادة
// تحميل، وتُقارن بكسلًا ببكسل على 360 و390 و411 وفي كل موضع نزول. يفشل فوق 0.05%.
//   VANTARA_PLAYWRIGHT_MODULE=… node tools/ui-qa/manga-home-lock.mjs [مرجع git]
import { execFileSync } from 'node:child_process';
import { launch, sleep } from './rig.mjs';
const ref = process.argv[2] ?? 'f43abebd'; let bad = 0;
const old = (path) => { try { return execFileSync('git', ['show', `${ref}:apps/web${path}`], { maxBuffer: 1e8, stdio: ['ignore', 'pipe', 'ignore'] }); } catch { return Buffer.from(''); } };
for (const [width, height] of [[360, 740], [390, 844], [411, 891]]) {
  const h = await launch({ section: 'manga', viewport: { width, height }, scale: 1 }); const p = h.page;
  await p.route('**/__old/**', (r) => r.fulfill({ contentType: 'text/css', body: old(new URL(r.request().url()).pathname.replace('/__old', '')) }));
  await p.waitForSelector('.mg-hero', { timeout: 25_000 }); await sleep(2500);
  const swap = (on) => p.evaluate(async (on) => { await Promise.all([...document.querySelectorAll('link[rel="stylesheet"]')].map((l) => new Promise((done) => { const n = l.cloneNode(); n.href = (on ? '/__old' : '') + new URL(l.href).pathname.replace(/^\/__old/, '') + '?v=' + Date.now(); n.onload = n.onerror = () => { l.remove(); done(); }; l.after(n); }))); }, on);
  const tops = await p.evaluate(() => Array.from({ length: 8 }, (_, i) => Math.round(i * innerHeight * 0.7)).filter((y) => y < document.documentElement.scrollHeight - innerHeight * 0.3));
  const take = async (on) => { await swap(on); await sleep(500); const out = []; for (const y of tops) { await p.evaluate((y) => scrollTo({ top: y, behavior: 'instant' }), y); await sleep(500); await p.evaluate(() => { for (const a of document.getAnimations()) { try { a.finish(); } catch { a.pause(); } } }); out.push((await p.screenshot({ animations: 'disabled' })).toString('base64')); } await p.evaluate(() => scrollTo(0, 0)); return out; };
  const was = await take(true), now = await take(false);
  for (let i = 0; i < tops.length; i += 1) {
    const share = await p.evaluate(async ([a, b]) => { const px = async (s) => { const im = await createImageBitmap(await (await fetch(`data:image/png;base64,${s}`)).blob()); const c = new OffscreenCanvas(im.width, im.height), g = c.getContext('2d'); g.drawImage(im, 0, 0); return g.getImageData(0, 0, im.width, im.height).data; }; const x = await px(a), y = await px(b); let n = 0; for (let k = 0; k < x.length; k += 4) if (Math.max(Math.abs(x[k] - y[k]), Math.abs(x[k + 1] - y[k + 1]), Math.abs(x[k + 2] - y[k + 2])) > 2) n += 1; return n / (x.length / 4); }, [was[i], now[i]]);
    if (share > 0.0005) bad += 1; console.log(`${width} عند ${tops[i]}: ${(share * 100).toFixed(3)}%${share > 0.0005 ? '  اختلف' : ''}`);
  }
  await h.close?.();
}
console.log(bad ? `اختلفت في ${bad} موضعًا` : 'كما اعتمدها المالك'); process.exit(bad ? 1 : 0);
