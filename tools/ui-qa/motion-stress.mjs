// اختبار تكرار نظام الحركة (VANTARA Motion System): ما يراه المستخدم بعد كل حركة، لا ما فعله الكود.
//
// «ظاهر» هنا يعني كل ما يلي معًا، لا وجود العنصر في الشجرة:
//   في الشاشة بحجم غير صفري · لا display:none ولا content-visibility:hidden في أسلافه · visibility ظاهرة ·
//   الشفافية الفعلية (حاصل ضرب شفافية العنصر وأسلافه) ≥ 0.5 · الصورة محمّلة ومفكوكة (naturalWidth > 0) ·
//   وelementFromPoint عند نقطة منه يعيده هو أو أحد أبنائه (لا شيء يغطيه).
//
// السيناريوهات (كلها في القشرة الحقيقية mountV35):
//   switch    تبديل الأقسام بالمبدّل N مرة، كل خامسة مقاطَعة في منتصفها بوجهة أخرى
//   work      فتح عمل والرجوع منه N مرة في الأقسام الثلاثة، بعضها رجوع في منتصف الدخول؛ الرجوع يعيد موضع التمرير
//   idle      الصفحة مفتوحة IDLE_MS: لا حلقة إطارات في الخمول، والذاكرة وعدد العناصر والحركات لا تنمو
//   boot      الإقلاع البارد والدافئ: الزمن حتى يظهر أول غلاف فعلًا
//   film      ما خرج إلى الشاشة نفسها، صورةً صورة، من لمس عمل حتى يهدأ ثم الرجوع: الإضاءة تنزل مرة وتصعد مرة
// بعد كل خطوة: لا بقايا حركة (طبقات، صفحات مغادرة، أنماط مضمّنة)، والقسم أو الصفحة الظاهر هو المطلوب وحده،
// ولا لمسة تصل لما خلفه. وتُقاس الإطارات: أطول إطار وp95 لكل حركة، ضمن ميزانية.
//
// node tools/ui-qa/motion-stress.mjs [switch,work,idle,boot]
//   N=50 · IDLE_MS=600000 (10 دقائق) · RATE=1 (إبطاء المعالج) · BUDGET_FRAME_MS (أطول إطار مسموح لكل حركة)
import { launch, boot, sleep, PAGE_OF } from './rig.mjs';
import { PROBES, stats, until, homeSettled, workSettled, pageSettled, imagesContained } from './seen.mjs';

const which = new Set((process.argv[2] ?? 'switch,work,film,pages,indicator,idle,boot').split(','));
const N = Number(process.env.N ?? 50);
const IDLE_MS = Number(process.env.IDLE_MS ?? 600000);
const RATE = Number(process.env.RATE ?? 1);
// على جهاز CI بلا إبطاء: إطار فوق هذا الحد أثناء حركة = تجمّد يراه المستخدم
const BUDGET_FRAME_MS = Number(process.env.BUDGET_FRAME_MS ?? 160) * RATE;
const BUDGET_P95_MS = Number(process.env.BUDGET_P95_MS ?? 50) * RATE;
const BUDGET_BOOT_MS = Number(process.env.BUDGET_BOOT_MS ?? 6000) * RATE;
const failures = [];
const fail = (where, what) => { failures.push(`${where}: ${what}`); console.log(`FAIL ${where}: ${what}`); };

async function open(section, opts = {}) {
  const h = await launch({ section, viewport: { width: 390, height: 844 }, mobile: true, net: 'fixture', scale: 1, ...opts });
  await h.page.evaluate(PROBES);
  if (RATE > 1) { const cdp = await h.page.context().newCDPSession(h.page); await cdp.send('Emulation.setCPUThrottlingRate', { rate: RATE }); h.cdp = cdp; }
  return h;
}

async function switchScenario() {
  const h = await open('manga'); const p = h.page; await sleep(3500);
  const order = ['anime', 'cinema', 'manga'];
  const perFrame = [];
  let headerIcons = null;
  for (let i = 0; i < N; i += 1) {
    const to = order[i % 3];
    const interrupt = i % 5 === 4;
    const stop = await p.evaluateHandle(() => window.__frames());
    await p.evaluate(() => document.getElementById('sectionSwitch').click()); await sleep(450);
    let target = to;
    if (interrupt) {
      const other = order[(i + 1) % 3];
      await p.evaluate((n) => document.querySelector(`#secOpt-${n}`)?.click(), other); await sleep(150);
      await p.evaluate(() => document.getElementById('sectionSwitch').click()); await sleep(200);
      await p.evaluate((n) => document.querySelector(`#secOpt-${n}`)?.click(), to);
    } else {
      // الاختيار يُرى عند اللمسة نفسها: الخيار المختار محدد في الإطار التالي، قبل أي عمل للقسم
      const marked = await p.evaluate((n) => new Promise((res) => { document.querySelector(`#secOpt-${n}`)?.click(); requestAnimationFrame(() => res(document.querySelector(`#secOpt-${n}`)?.classList.contains('current'))); }), target);
      if (!marked) fail(`switch ${i + 1} → ${target}`, 'the chosen section is not highlighted on the frame after the tap');
    }
    const r = await until(p, homeSettled, target, 3000);
    const f = await p.evaluate((s) => s(), stop);
    // الترويسة لا تقفز بين الأقسام: الجرس والقائمة والبحث بالمقاس والموضع نفسيهما في الأقسام الثلاثة
    const icons = await p.evaluate(() => [...document.querySelectorAll('#home > .header .icon-btn .icon, #home > .header .notify-dot')].map((n) => { const b = n.getBoundingClientRect(); return [b.left, b.top, b.width, b.height].map((v) => Math.round(v * 2) / 2).join(','); }).join(' '));
    headerIcons ??= icons;
    if (icons !== headerIcons) fail(`switch ${i + 1} → ${target}`, `header icons moved between sections: ${headerIcons} → ${icons}`);
    perFrame.push(stats(f));
    if (!r.ok) fail(`switch ${i + 1} → ${target}${interrupt ? ' (interrupted)' : ''}`, r.why);
  }
  report('switch', perFrame);
  await h.close();
}

async function workScenario() {
  const sets = [['manga', 'manga'], ['anime', 'anime'], ['cinema', 'series']];
  const perFrame = [];
  for (const [section, kind] of sets) {
    const h = await open(section); const p = h.page; await sleep(3500);
    const page = PAGE_OF[kind];
    const rounds = Math.ceil(N / sets.length);
    for (let i = 0; i < rounds; i += 1) {
      const y = 180 + (i % 3) * 60;
      await p.evaluate((y) => scrollTo({ top: y, behavior: 'instant' }), y); await sleep(120);
      const y0 = await p.evaluate(() => Math.round(scrollY));
      const early = i % 6 === 5; // رجوع في منتصف الدخول
      let stop = await p.evaluateHandle(() => window.__frames());
      await p.evaluate(({ k, n }) => window.__open(k, n), { k: kind, n: 1 + (i % 4) });
      if (!early) {
        const r = await until(p, workSettled, { page }, 4000);
        perFrame.push(stats(await p.evaluate((s) => s(), stop)));
        if (!r.ok) fail(`${section} open ${i + 1}`, r.why);
        stop = await p.evaluateHandle(() => window.__frames());
      } else await sleep(140);
      await p.evaluate(() => document.querySelector('.page.active [data-act="goBack"], .page.active [aria-label="رجوع"]')?.click());
      const r = await until(p, homeSettled, section, 4000);
      perFrame.push(stats(await p.evaluate((s) => s(), stop)));
      if (!r.ok) fail(`${section} back ${i + 1}${early ? ' (mid-entry)' : ''}`, r.why);
      const y1 = await p.evaluate(() => Math.round(scrollY));
      if (Math.abs(y1 - y0) > 4) fail(`${section} back ${i + 1}`, `scroll not restored: was ${y0}, now ${y1}`);
    }
    await h.close();
  }
  report('work', perFrame);
}

/**
 * «لا وميض واحد» (المالك، 31 ديسمبر 2026). الرئيسية كانت تخفت للنصف، ثم يغيب شريطها، ثم تعود بكامل إضاءتها لحظة قبل أن تذهب؛
 * وكان المعالج مشغولًا حينها، فلا يراه كود الصفحة ولا getComputedStyle. الشاشة وحدها تراه: تُصوَّر، ويُقاس سطوع أعلاها ووسطها
 * وأسفلها. انتقال واحد = نزول ثم صعود؛ وما وصل بعده يزيد ولا يغيب ليعود.
 */
const TURN = 4; // فرق سطوع (من 255) دونه لا يُعد انقلابًا: ضغط الصورة وتبدّل كلمة
function turns(list) {
  let n = 0, way = 0, edge = list[0];
  for (const v of list) {
    if (way >= 0 && v < edge - TURN) { if (way) n += 1; way = -1; edge = v; } else if (way <= 0 && v > edge + TURN) { if (way) n += 1; way = 1; edge = v; } else if (way === 1 ? v > edge : way === -1 ? v < edge : false) edge = v;
  }
  return n;
}
async function filmScenario() {
  for (const [section, kind] of [['manga', 'manga'], ['anime', 'anime'], ['cinema', 'series']]) {
    const h = await open(section); const p = h.page; await sleep(3500);
    const eye = await p.context().newPage(); // تفك الصور وتقيسها بعيدًا عن الصفحة المصوَّرة
    await p.bringToFront();
    const cdp = await p.context().newCDPSession(p); let shots = null;
    cdp.on('Page.screencastFrame', (e) => { void cdp.send('Page.screencastFrameAck', { sessionId: e.sessionId }).catch(() => {}); shots?.push([e.metadata.timestamp, e.data]); });
    await p.evaluate(() => scrollTo({ top: 240, behavior: 'instant' })); await sleep(900);
    for (const act of ['open', 'back']) {
      shots = []; await cdp.send('Page.startScreencast', { format: 'jpeg', quality: 80, everyNthFrame: 1 }); await sleep(250);
      await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
      if (act === 'open') await p.evaluate((k) => window.__open(k, 1), kind); else await p.evaluate(() => document.querySelector('.page.active [data-act="goBack"], .page.active [aria-label="رجوع"]')?.click());
      await sleep(act === 'open' ? 2800 : 1800); await cdp.send('Page.stopScreencast'); await cdp.send('Emulation.setCPUThrottlingRate', { rate: RATE });
      const film = shots.sort((a, b) => a[0] - b[0]).map((x) => x[1]); shots = null;
      const light = await eye.evaluate(async (all) => {
        const c = new OffscreenCanvas(39, 84), g = c.getContext('2d', { willReadFrequently: true }), out = [];
        for (const d of all) { const bmp = await createImageBitmap(await (await fetch(`data:image/jpeg;base64,${d}`)).blob()); g.drawImage(bmp, 0, 0, 39, 84); const px = g.getImageData(0, 0, 39, 84).data, sum = [0, 0, 0]; for (let i = 0; i < px.length; i += 4) sum[Math.min(2, Math.floor(i / px.length * 3))] += (px[i] + px[i + 1] + px[i + 2]) / 3; out.push(sum.map((v) => v / (39 * 28))); }
        return out;
      }, film);
      const seen = ['top', 'middle', 'bottom'].map((name, k) => [name, turns(light.map((v) => v[k])), light.map((v) => Math.round(v[k]))]);
      console.log(`film ${section} ${act}: ${film.length} pictures · turns ${seen.map(([name, n]) => `${name} ${n}`).join(', ')}`);
      if (film.length < 8) fail(`film ${section} ${act}`, `only ${film.length} pictures reached the screen`);
      for (const [name, n, list] of seen) if (n > 1) fail(`film ${section} ${act}`, `the ${name} of the screen changed direction ${n} times: ${list.filter((v, i) => v !== list[i - 1]).join(' ')}`);
    }
    await h.close();
  }
}

function report(name, perFrame) {
  if (!perFrame.length) return;
  const maxes = perFrame.map((s) => s.max).sort((a, b) => a - b);
  const p95s = perFrame.map((s) => s.p95).sort((a, b) => a - b);
  const worst = maxes.at(-1), medianMax = maxes[Math.floor(maxes.length / 2)], p95ofP95 = p95s[Math.floor(p95s.length * 0.95)];
  console.log(`${name}: ${perFrame.length} motions · longest frame: median ${medianMax}ms, worst ${worst}ms · frame p95 (95th of motions) ${p95ofP95}ms`);
  if (medianMax > BUDGET_FRAME_MS) fail(name, `median longest frame ${medianMax}ms > ${BUDGET_FRAME_MS}ms`);
  if (p95ofP95 > BUDGET_P95_MS) fail(name, `frame p95 ${p95ofP95}ms > ${BUDGET_P95_MS}ms`);
}

async function pagesScenario() {
  const desktop = ['الإضافات', 'الإعدادات', 'مكتبتي', 'الإضافات']; // «الموجز» ورقة لا صفحة
  const h = await open('anime', { viewport: { width: 1440, height: 900 }, mobile: false }); const p = h.page; await sleep(3500);
  for (const label of desktop) {
    await p.evaluate((t) => [...document.querySelectorAll('.drawer-item')].find((x) => x.textContent.trim().startsWith(t))?.click(), label);
    const r = await until(p, pageSettled, null, 4000);
    if (!r.ok) fail(`desktop page «${label}»`, r.why);
    await p.evaluate(() => [...document.querySelectorAll('.drawer-item')].find((x) => x.textContent.trim().startsWith('الرئيسية'))?.click());
    const back = await until(p, homeSettled, 'anime', 4000);
    if (!back.ok) fail(`desktop back home from «${label}»`, back.why);
  }
  await h.close();
  const m = await open('manga'); const q = m.page; await sleep(3500);
  for (const [name, sel] of [['مكتبتي', '#bottomNav [data-arg="library"]'], ['الإشعارات', '[data-act="navTo"][data-arg="notifications"]'], ['مكتبتي', '#bottomNav [data-arg="library"]']]) {
    await q.evaluate((s) => document.querySelector(s)?.click(), sel);
    const r = await until(q, pageSettled, null, 4000);
    if (!r.ok) fail(`phone page «${name}»`, r.why);
    await q.evaluate(() => document.querySelector('#bottomNav [data-arg="home"]')?.click());
    const back = await until(q, homeSettled, 'manga', 4000);
    if (!back.ok) fail(`phone back home from «${name}»`, back.why);
  }
  await m.close();
  // البحث الموحد: قائمة الرائج بأغلفة صغيرة، لا صورة تملأ الشاشة (بلاغ المالك)
  const u = await open('anime', { unified: true }); const r0 = u.page; await sleep(3500);
  // الموحد بلا زر مبدّل: الأزرار الأربعة قريبة كما في الأقسام (لا تتباعد لتملأ عرض الشريط)
  const gap = await r0.evaluate(() => { const c = [...document.querySelectorAll('#bottomNav .nav')].filter((n) => n.getBoundingClientRect().width).map((n) => { const b = n.getBoundingClientRect(); return b.left + b.width / 2; }).sort((a, b) => a - b); return Math.max(...c.slice(1).map((x, i) => x - c[i])); });
  if (gap > 72) fail('unified bar', `buttons ${Math.round(gap)}px apart (the bar spreads them out with no switch button)`);
  await sleep(800); // بعد انتقال الكبسولات
  const tilt = await r0.evaluate(() => window.__indicatorOff());
  if (tilt > 2.5) fail('unified bar', `selection ${tilt.toFixed(1)}px off the Home button (tilted)`);
  await r0.evaluate(() => [...document.querySelectorAll('#bottomNav .nav')].find((n) => n.dataset.page === 'search')?.click());
  const us = await until(r0, imagesContained, '#search.active', 5000); // صفحة البحث الواحدة حلّت محل ورقة البحث الموحد (قرار المالك: «اكتشف غير البحث»)
  if (!us.ok) fail('unified search', us.why);
  await u.close();
}

/**
 * تحديد الشريط متزامن مع زره في كل إطار، أثناء فتح المبدّل وإغلاقه، ومع المقاطعة والضغط السريع (طلب المالك: لا انزلاق
 * متأخر ولا اختفاء ولا قفزة). لكل إطار: بُعد مركز التحديد الظاهر عن مركز أيقونة الزر النشط الظاهرة، ما دام التحديد ظاهرًا.
 * ويُعدّ التخطيط أثناء الحركة: لا حساب تخطيط في كل إطار.
 */
async function indicatorScenario() {
  for (const unified of [false, true]) {
    const h = await open('anime', { unified }); const p = h.page; await sleep(3500);
    const cdp = h.cdp ?? await p.context().newCDPSession(p); await cdp.send('Performance.enable');
    const layouts = async () => (await cdp.send('Performance.getMetrics')).metrics.find((m) => m.name === 'LayoutCount').value;
    const sequences = unified ? [['rapid taps between pages', [['nav', 'library', 0], ['nav', 'home', 90], ['nav', 'library', 60], ['nav', 'home', 0]]]] : [
      ['open then close without choosing', [['open', 0, 700], ['close', 0, 0]]],
      ['open and choose another section', [['open', 0, 700], ['pick', 'cinema', 0]]],
      ['interrupted: open, close at 80ms, reopen at 60ms, close', [['open', 0, 80], ['close', 0, 60], ['open', 0, 300], ['close', 0, 0]]],
      ['open and choose back', [['open', 0, 700], ['pick', 'anime', 0]]],
    ];
    for (const [name, steps] of sequences) {
      const l0 = await layouts();
      const r = await p.evaluate(async (steps) => {
        const frames = []; const t0 = performance.now(); let running = true;
        const d = document.getElementById('bottomNav'); const ind = d.querySelector(':scope > .dock-ind');
        const tick = (t) => {
          const nav = d.querySelector('.nav.active');
          const shown = Number(getComputedStyle(ind).opacity) * Number(getComputedStyle(ind, '::before').opacity);
          if (nav && shown > 0.05) {
            const a = ind.getBoundingClientRect(); const ic = (nav.querySelector('.icon, .dock-local-avatar') ?? nav).getBoundingClientRect();
            frames.push({ t: Math.round(t - t0), x: a.left + a.width / 2, off: Math.abs((a.left + a.width / 2) - (ic.left + ic.width / 2)), shown: +shown.toFixed(2) });
          }
          if (running) requestAnimationFrame(tick);
        };
        requestAnimationFrame(tick);
        const wait = (ms) => new Promise((res) => setTimeout(res, ms));
        for (const [kind, arg, after] of steps) {
          if (kind === 'open' || kind === 'close') document.getElementById(kind === 'open' ? 'sectionSwitch' : 'dockScrim')?.click();
          else if (kind === 'pick') document.querySelector(`#secOpt-${arg}`)?.click();
          else if (kind === 'nav') document.querySelector(`#bottomNav .nav[data-page="${arg}"]`)?.click();
          await wait(after);
        }
        await wait(1400); running = false;
        const sliding = steps.some(([k]) => k === 'nav');
        // بين زرّين ينزلق التحديد إلى الجديد (بالتصميم): يُحكم بالاستمرار (لا قفزة بين إطارين) وبالوصول؛ وفي المبدّل بالتزامن في كل إطار
        const judged = sliding ? frames.slice(-3) : frames;
        const worst = judged.reduce((m, f) => (f.off > m.off ? f : m), { off: 0, t: 0 });
        let jump = 0, jumpAt = 0;
        for (let i = 1; i < frames.length; i++) { const d = Math.abs(frames[i].x - frames[i - 1].x); if (d > jump) { jump = d; jumpAt = frames[i].t; } }
        return { frames: frames.length, worstOff: +worst.off.toFixed(1), at: worst.t, jump: +jump.toFixed(1), jumpAt, sliding };
      }, steps);
      const lay = (await layouts()) - l0;
      console.log(`indicator ${unified ? 'unified' : 'sections'} · ${name}: ${r.frames} visible frames, worst ${r.worstOff}px at ${r.at}ms (${r.sliding ? 'after the slide' : 'every frame'}), largest step between frames ${r.jump}px, ${lay} layouts`);
      // 1px ثابت من تصميم الأيقونة (inkOffset): الحد 2.5px
      if (r.worstOff > 2.5) fail(`indicator ${name}`, `selection ${r.worstOff}px off its button at ${r.at}ms`);
      // قفزة: انتقال أكبر من خانة كاملة بين إطارين متتاليين (الانزلاق السريع على 60Hz أقل من ذلك بكثير)
      if (r.jump > 60) fail(`indicator ${name}`, `selection jumped ${r.jump}px in one frame at ${r.jumpAt}ms`);
      // المبدّل وحده بلا تنقّل صفحات: لا تخطيط في كل إطار (الحركة نحو 25–40 إطارًا لكل فتح أو إغلاق).
      // المسموح لكل فعل: قراءة قبل التغيير وبعده (FLIP)، وتخطيط الإطار التالي للتغيير، ونقل التركيز = 5 على الأكثر.
      // اختيار قسم يضيف عمل تبديل القسم نفسه فلا يُعدّ هنا
      const budget = steps.length * 5;
      if (!r.sliding && !steps.some(([k]) => k === 'pick') && lay > budget) fail(`indicator ${name}`, `${lay} layouts during ${steps.length} open/close actions (layout every frame)`);
      await sleep(600);
    }
    await h.close();
  }
}

async function idleScenario() {
  const h = await open('anime'); const p = h.page; await sleep(4000);
  const cdp = h.cdp ?? await p.context().newCDPSession(p);
  await cdp.send('HeapProfiler.enable');
  const measure = async () => {
    await cdp.send('HeapProfiler.collectGarbage');
    const heap = (await cdp.send('Runtime.getHeapUsage')).usedSize;
    return { heap, ...(await p.evaluate(() => ({ nodes: document.getElementsByTagName('*').length, anims: document.getAnimations().filter((a) => a.playState === 'running').length }))) };
  };
  const a = await measure();
  // حلقات الإطارات في الخمول: كل rAF يُعدّ خلال 3 ثوانٍ (تُستثنى الحركات المركّبة: لا تحتاج الخيط الرئيسي)
  await p.evaluate(() => { window.__raf = 0; const o = window.requestAnimationFrame.bind(window); window.requestAnimationFrame = (fn) => o((t) => { window.__raf += 1; fn(t); }); });
  const steps = Math.max(1, Math.round(IDLE_MS / 30000));
  for (let i = 0; i < steps; i += 1) await sleep(IDLE_MS / steps);
  const raf = await p.evaluate(async () => { const r0 = window.__raf; await new Promise((r) => setTimeout(r, 3000)); return window.__raf - r0; });
  const b = await measure();
  const grow = (b.heap - a.heap) / 1048576;
  console.log(`idle ${Math.round(IDLE_MS / 1000)}s: heap ${(a.heap / 1048576).toFixed(1)} → ${(b.heap / 1048576).toFixed(1)}MB · nodes ${a.nodes} → ${b.nodes} · running animations ${a.anims} → ${b.anims} · rAF callbacks in 3s at rest: ${raf}`);
  if (grow > 8) fail('idle', `heap grew ${grow.toFixed(1)}MB at rest`);
  if (b.nodes > a.nodes * 1.05 + 20) fail('idle', `DOM grew ${a.nodes} → ${b.nodes} at rest`);
  if (b.anims > a.anims + 2) fail('idle', `running animations grew ${a.anims} → ${b.anims}`);
  if (raf > 6) fail('idle', `${raf} animation-frame callbacks in 3s at rest (a loop keeps the main thread awake)`);
  // بعد دورات كثيرة: لا تسرّب
  await h.close();
}

async function bootScenario() {
  for (const kind of ['cold', 'warm']) {
    for (const section of ['manga', 'anime', 'cinema']) {
      const h = await open(section); const p = h.page;
      if (kind === 'warm') { await sleep(2500); await p.reload(); await p.evaluate(PROBES); }
      if (kind === 'warm') await boot(p, { section });
      const r = await until(p, (s) => { const v = document.getElementById(`${s}Home`); const a = v && window.__firstArt(v); return a ? window.__seen(a) : 'no cover yet'; }, section, 6000);
      // من بدء التنقل في الصفحة نفسها حتى رأت العين أول غلاف (حد أعلى: يشمل زمن فحصنا)
      const ms = r.ok ? await p.evaluate(() => Math.round(performance.now())) : null;
      console.log(`boot ${kind} ${section}: first cover seen ${r.ok ? ms + 'ms after navigation' : 'never'}`);
      if (!r.ok) fail(`boot ${kind} ${section}`, r.why);
      else if (ms > BUDGET_BOOT_MS) fail(`boot ${kind} ${section}`, `first cover after ${ms}ms > ${BUDGET_BOOT_MS}ms`);
      await h.close();
    }
  }
}

if (which.has('switch')) await switchScenario();
if (which.has('work')) await workScenario();
if (which.has('film')) await filmScenario();
if (which.has('pages')) await pagesScenario();
if (which.has('indicator')) await indicatorScenario();
if (which.has('idle')) await idleScenario();
if (which.has('boot')) await bootScenario();
console.log(failures.length ? `\n${failures.length} failures` : '\nmotion-stress: all passed');
process.exit(failures.length ? 1 : 0);
