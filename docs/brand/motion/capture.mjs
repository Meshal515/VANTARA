// يلتقط كل مشهد إطارًا إطارًا: يوقف الحركات عند أزمنة ثابتة ويصوّر (الحركة نفسها، لا محاكاة)
const { chromium } = await import('/opt/node-tools/node_modules/playwright/index.mjs');
const here = new URL('.', import.meta.url).pathname;
const b = await chromium.launch({ args: ['--allow-file-access-from-files'] });
const p = await b.newPage({ viewport: { width: 900, height: 1000 }, deviceScaleFactor: 1.5 });
await p.goto('file://' + here + 'index.html'); await p.waitForLoadState('networkidle'); await p.waitForTimeout(800);
const ids = await p.$$eval('.scene', (s) => s.map((x) => [x.id, Number(x.dataset.dur)]));
for (const [id, dur] of ids) {
  await p.evaluate((id) => window.playScene(id), id);
  const steps = [0, 0.15, 0.3, 0.5, 0.75, 1].map((f) => Math.round(f * dur));
  for (const t of steps) {
    await p.evaluate(({ id, t }) => document.getElementById(id).getAnimations({ subtree: true }).forEach((a) => { a.pause(); a.currentTime = t; }), { id, t });
    const el = await p.$(`#${id} [data-anim]`) ?? await p.$(`#${id} .pv`);
    await (await p.$(`#${id} > :not(h2)`)).screenshot({ path: `${here}frames/${id}-${String(t).padStart(3, '0')}.png` });
  }
}
await b.close();
console.log('ok');
