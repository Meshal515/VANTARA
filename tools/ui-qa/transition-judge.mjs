// قاضي الوصل: لا شيء يختفي ثم يرجع، ولا يُستبدل فجأة، ولا في غير موضعه، في كل انتقال داخل التطبيق.
// التطبيق الحقيقي (mountV35) بأعمال المعاينة (24 عملًا بصور مختلفة: demo-works.js)، بساعة مبطّأة، وعين تعدّ كل ما على الشاشة
// في كل إطار (judge-probe.mjs). ما يقوله عن Chromium لا يثبت WebView أندرويد.
//
// node tools/ui-qa/transition-judge.mjs <سيناريو,سيناريو|مجموعة:> [phone|pc] [out]
//   SLOW=5 معامل الإبطاء · FILM=1 يحفظ فيلم كل انتقال بسرعته الحقيقية · STRIP=1 شريط إطارات حول كل عيب · NET_MS تأخر الردود
//   JSON=مسار: النتيجة كاملة للمقارنة قبل/بعد
import { execFileSync } from 'node:child_process';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { launch, sleep } from './rig.mjs';
import { EYE, judge } from './judge-probe.mjs';
import { SCENES } from './judge-scenes.mjs';

const VIEW = { phone: { width: 390, height: 844 }, pc: { width: 1280, height: 720 } };

/** تطبيق مفتوح بأعمال المعاينة وساعة تُبطّأ عند الطلب. */
export async function openApp({ size = 'phone', section = 'cinema', appearance = {}, unified = false, settle = 3600, scale = 1, rows = {}, syncExtra = {}, slow = Number(process.env.SLOW ?? 5) } = {}) {
  const view = VIEW[size];
  const h = await launch({ section, unified, viewport: view, mobile: size === 'phone', scale, rows, syncExtra, appearance: { pureBlack: true, ...appearance }, demo: true, init: EYE,
    // لقطات الحلقات في أعمال المعاينة هي صور أعمال أخرى: تُعلَّم كي لا تُحسب «اسم عمل فوق صورة عمل آخر»
    rewrites: { '/v35/live-preview/demo-works.js': [['map((w) => w.wide);', "map((w) => `${w.wide}#still`);"]] } });
  const { page } = h;
  const cdp = await h.context.newCDPSession(page);
  await cdp.send('Animation.enable');
  const titles = await page.evaluate(async () => { const { WORKS } = await import('/v35/live-preview/demo-works.js'); return Object.fromEntries(Object.values(WORKS).flat().map((w) => [w.key, w.title])); });
  let k = 1;
  const wait = (ms) => sleep(ms * k);
  const speed = async (by) => { k = by; await Promise.all([page.evaluate((x) => window.__judge.slow(x), by), cdp.send('Animation.setPlaybackRate', { playbackRate: 1 / by })]); };
  const centre = async (sel) => {
    const at = await page.evaluate((s) => { const n = [...document.querySelectorAll(s)].find((x) => { const r = x.getBoundingClientRect(); return r.width > 0 && r.height > 0 && r.right > 0 && r.left < innerWidth && r.bottom > 0 && r.top < innerHeight && x.checkVisibility?.({ contentVisibilityAuto: true, opacityProperty: true, visibilityProperty: true }) !== false; }); if (!n) return null; const r = n.getBoundingClientRect(); return [Math.max(2, Math.min(innerWidth - 2, r.left + r.width / 2)), Math.max(2, Math.min(innerHeight - 2, r.top + r.height / 2))]; }, sel);
    if (!at) throw new Error(`لا عنصر ظاهر: ${sel}`);
    return at;
  };
  const point = (type, x, y) => (size === 'phone'
    ? cdp.send('Input.dispatchTouchEvent', { type: { down: 'touchStart', move: 'touchMove', up: 'touchEnd' }[type], touchPoints: type === 'up' ? [] : [{ x, y }] })
    : cdp.send('Input.dispatchMouseEvent', { type: { down: 'mousePressed', move: 'mouseMoved', up: 'mouseReleased' }[type], x, y, button: 'left', buttons: type === 'up' ? 0 : 1, clickCount: type === 'move' ? 0 : 1 }));
  const app = {
    ...h, cdp, view, size, titles, wait, speed, slow,
    async tap(sel, hold = 60) { const [x, y] = await centre(sel); await point('down', x, y); await wait(hold); await point('up', x, y); },
    /** سحب بإصبع حقيقي: dx وdy بالبكسل خلال ms. hold: توقّف قبل الرفع (بلا نفضة). */
    async swipe(sel, dx, dy = 0, { ms = 240, hold = 0, up = true } = {}) {
      const [x, y] = Array.isArray(sel) ? sel : await centre(sel);
      await point('down', x, y);
      const steps = Math.max(6, Math.round(ms / 8)), t0 = Date.now();
      for (let i = 1; i <= steps; i += 1) { await point('move', x + (dx * i) / steps, y + (dy * i) / steps); const due = t0 + (ms * k * i) / steps - Date.now(); if (due > 0) await sleep(due); }
      if (hold) await wait(hold);
      if (up) await point('up', x + dx, y + dy);
    },
    run: (fn, arg) => page.evaluate(fn, arg),
    /** سجّل `act` وما بعده `ms`، واحكم عليه. */
    async see(name, act, ms = 900, opts = {}) {
      await speed(slow);
      const shots = [];
      const film = Boolean(process.env.FILM || process.env.STRIP);
      const keep = (e) => { shots.push({ at: e.metadata.timestamp * 1000, data: e.data }); void cdp.send('Page.screencastFrameAck', { sessionId: e.sessionId }).catch(() => {}); };
      if (film) { cdp.on('Page.screencastFrame', keep); await cdp.send('Page.startScreencast', { format: 'jpeg', quality: 72, everyNthFrame: 1 }); }
      await page.evaluate(() => window.__judge.start());
      await wait(40);
      await act(app);
      await wait(ms);
      const got = await page.evaluate(() => window.__judge.stop());
      if (film) { await cdp.send('Page.stopScreencast'); cdp.off('Page.screencastFrame', keep); }
      await speed(1);
      const found = judge(got, { view, titles, scroll: Boolean(opts.scroll) }).filter((d) => !(opts.allow?.(d)));
      const t0 = got.frames[0]?.r ?? 0;
      return { name, found, frames: got.frames.length, ms: got.frames.at(-1)?.t ?? 0, shots: shots.map((s) => ({ t: (s.at - t0) / slow, data: s.data })), got };
    },
  };
  await page.waitForTimeout(settle);
  return app;
}

const print = (r) => {
  const weight = r.found.reduce((s, d) => s + d.area, 0);
  console.log(`${r.found.length ? 'FAIL' : 'ok  '} ${r.name}: ${r.found.length} عيبًا (وزن ${weight.toFixed(2)}) · ${r.frames} عينة في ${Math.round(r.ms)}ms`);
  for (const d of r.found) console.log(`       ${String(d.t).padStart(4)}ms ${d.name} ×${d.count} [${d.page}] ${Math.round(d.area * 100)}%: ${d.what.slice(0, process.env.VERBOSE ? 9 : 2).join(' · ')}${process.env.VERBOSE ? `\n              ${d.path}` : ''}`);
};

/** شريط إطارات بأوقاتها حول عيب، وفيلم كامل بالسرعة الحقيقية. */
async function pictures(r, dir) {
  const slug = r.slug;
  const tmp = path.join(dir, `.${slug}`);
  await rm(tmp, { recursive: true, force: true });
  await mkdir(tmp, { recursive: true });
  await Promise.all(r.shots.map((s, i) => writeFile(path.join(tmp, `${String(i).padStart(4, '0')}.jpg`), Buffer.from(s.data, 'base64'))));
  if (process.env.FILM && r.shots.length > 2) {
    const lines = r.shots.map((s, i) => `file '${String(i).padStart(4, '0')}.jpg'\nduration ${Math.max(0.001, ((r.shots[i + 1]?.t ?? s.t + 120) - s.t) / 1000).toFixed(4)}`).join('\n');
    await writeFile(path.join(tmp, 'list.txt'), `${lines}\n`);
    execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'concat', '-safe', '0', '-i', path.join(tmp, 'list.txt'), '-vf', 'fps=60,scale=trunc(iw/2)*2:trunc(ih/2)*2,format=yuv420p', '-c:v', 'libx264', '-crf', '18', path.join(dir, `${slug}.mp4`)]);
  }
  if (process.env.STRIP) for (const [n, d] of r.found.entries()) {
    const near = r.shots.map((s, i) => ({ i, t: s.t })).filter((s) => s.t > d.t - 45 && s.t < d.end + 45);
    const pick = near.length <= 10 ? near : Array.from({ length: 10 }, (_, i) => near[Math.round((i * (near.length - 1)) / 9)]);
    if (pick.length < 2) continue;
    execFileSync('ffmpeg', ['-v', 'error', '-y', ...pick.flatMap((s) => ['-i', path.join(tmp, `${String(s.i).padStart(4, '0')}.jpg`)]), '-filter_complex', `${pick.map((_, i) => `[${i}]scale=240:-2[v${i}]`).join(';')};${pick.map((_, i) => `[v${i}]`).join('')}hstack=inputs=${pick.length}`, '-frames:v', '1', path.join(dir, `${slug}-${n}-${d.kind}-${d.t}.jpg`)]);
  }
  await rm(tmp, { recursive: true, force: true });
}

if (process.argv[1]?.endsWith('transition-judge.mjs')) {
  const [want = 'section', size = 'phone', out = 'ui-qa-out/judge'] = process.argv.slice(2);
  const list = Object.entries(SCENES).filter(([id, s]) => want.split(',').some((w) => w === id || w === s.group || w === 'all') && (!s.only || s.only === size));
  if (!list.length) throw new Error(`لا سيناريو: ${want}. الموجود: ${Object.keys(SCENES).join(' ')}`);
  await mkdir(out, { recursive: true });
  const results = [];
  for (const [id, scene] of list) {
    const app = await openApp({ size, ...scene.app });
    try {
      for (const [i, r] of (await scene.run(app)).entries()) {
        r.scene = id; r.slug = `${size}-${id}${i ? `-${i}` : ''}`;
        print(r);
        if (process.env.FILM || process.env.STRIP) await pictures(r, out);
        results.push({ scene: id, size, name: r.name, frames: r.frames, ms: r.ms, found: r.found });
      }
      if (app.log.errors.length) console.log(`ERR  ${id}: ${app.log.errors[0].slice(0, 300)}`);
    } catch (e) { console.log(`ERR  ${id}: ${e.message}`); results.push({ scene: id, size, name: id, error: e.message, found: [] }); } finally { await app.close(); }
  }
  if (process.env.JSON) await writeFile(process.env.JSON, JSON.stringify(results));
  const bad = results.reduce((s, r) => s + r.found.length, 0);
  console.log(`\n${bad ? `${bad} عيبًا في ${results.filter((r) => r.found.length).length} انتقالًا من ${results.length}` : `كل الانتقالات موصولة (${results.length})`}`);
  process.exit(results.some((r) => r.error) || bad ? 1 : 0);
}
