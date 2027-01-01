/**
 * خريطة الرجوع على الجهاز (30 ديسمبر 2026): أهم خمسة مسارات بزر رجوع أندرويد الحقيقي داخل الحساب المحلي. الرجوع خطوة واحدة
 * إلى الشاشة نفسها، بتبويبها وموضع تمريرها (±4px) وعقدها نفسها. ومعها تبويبات الملف (الغلاف يبقى) وشرح القفل.
 * الخريطة كاملة على المتصفح: tools/ui-qa/back-map.mjs. مسار المحادثة يحتاج خادمًا، فهو هناك لا هنا.
 * `pressBack`: ضغطة الزر الحقيقي. لا تعتمد على الشبكة: السجل يُزرع بصيغته على الجهاز.
 */
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

/** سجل مشاهدة يكفي للتمرير، بالصيغة التي يحفظها التطبيق (vantara.anime.watch.v2)، بأغلفة مدمجة. */
export function seedHistory(count) {
  const key = Object.keys(localStorage).find((k) => k.startsWith('vantara.anime.watch.v2.user.'));
  if (!key) throw new Error('لا حساب محلي له سجل مشاهدة');
  const art = (i) => `data:image/svg+xml;utf8,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="200" height="300"><rect width="200" height="300" fill="hsl(${i * 23} 50% 40%)"/></svg>`)}`;
  const all = {};
  for (let i = 1; i <= count; i += 1) all[900000 + i] = { id: 900000 + i, title: `عمل الرحلة ${i}`, format: 'TV', poster: art(i), banner: null, episode: 3, at: Date.now() - (i === 1 ? 60_000 : i * 3_600_000), episodes: { 3: { position: 600, duration: 1440 } } };
  localStorage.setItem(key, JSON.stringify(all));
}

/** ما على الشاشة الآن. `mark`: عقد هذه اللقطة تُعلَّم، فتُعرف بعد الرجوع أهي نفسها. */
export function readScreen(mark) {
  const seen = (n) => { const r = n.getBoundingClientRect(); return r.width > 4 && r.bottom > 0 && r.top < innerHeight && n.checkVisibility({ contentVisibilityAuto: true, opacityProperty: true, visibilityProperty: true }); };
  const nodes = [...document.querySelectorAll('.page.active .an-hc, .page.active .sg-row, .page.active .pf-card')].filter(seen);
  if (mark) { for (const n of nodes) n.__journey = mark; window.__wasNodes = nodes.map((n) => [n, n.outerHTML]); window.__rebuilt = []; }
  return {
    page: document.querySelector('.page.active')?.id, y: Math.round(scrollY), nodes: nodes.length, marks: nodes.map((n) => n.__journey ?? null),
    tab: [...document.querySelectorAll('.page.active .library-tab.active, .page.active .pf-tab.is-on')].filter(seen).map((n) => n.textContent.trim()).join(),
    menu: Boolean(document.querySelector('.page.active .aw-menu.open')), drawer: Boolean(document.querySelector('#drawerBackdrop.open')), note: [...document.querySelectorAll('.pf-seal-note')].some(seen), exited: Boolean(window.__exited),
  };
}
/** من أعاد بناء مكتبة أو قائمة، وماذا تغيّر في أول بطاقة ضاعت: سقوط بلا هذا لا يُعرف سببه (31 ديسمبر 2026: سقط مرة من ثلاث). */
export function watchRebuilds() {
  if (window.__rebuilt) return;
  window.__rebuilt = [];
  for (const name of ['replaceChildren', 'replaceWith', 'remove']) {
    const own = Element.prototype[name];
    Element.prototype[name] = function (...a) {
      if (this.matches?.('.an-hc, .sg-row, .pf-card') || (name === 'replaceChildren' && this.querySelector?.('.an-hc, .sg-row, .pf-card'))) window.__rebuilt.push(`${Math.round(performance.now())} ${name} على ${this.id || this.className}: ${new Error().stack.split('\n').slice(2, 8).map((l) => l.trim().replace(/^at |https?:\/\/[^/]+/g, '')).join(' < ')}`);
      return own.apply(this, a);
    };
  }
}
export function whyRebuilt() {
  const lost = (window.__wasNodes ?? []).find(([n]) => !n.isConnected), now = [...document.querySelectorAll('.page.active .an-hc, .page.active .sg-row, .page.active .pf-card')];
  let change = lost ? 'ضاعت بلا بديل' : 'كلها في مكانها، والظاهر منها غيرها';
  if (lost) for (const n of now) { const a = lost[1], b = n.outerHTML; if (n.dataset.ref !== lost[0].dataset.ref) continue; let i = 0; while (i < a.length && a[i] === b[i]) i += 1; change = i === a.length ? 'البديل مطابق لها حرفًا بحرف' : `«${a.slice(Math.max(0, i - 60), i + 90)}» صار «${b.slice(Math.max(0, i - 60), i + 90)}»`; break; }
  return `${change} | ${(window.__rebuilt ?? []).slice(-4).join(' ؛ ')}`.slice(0, 1800);
}
/** عملان معروفان للجهاز (known-details.js)، الثاني بين «إذا عجبك هذا» في الأول: تُفتح صفحتاهما بلا شبكة. */
export async function seedDetails() {
  const { createStore } = await import('/lib/idb-store.js');
  const store = createStore({ name: 'vantara-anime-works', spaces: { detail: { ttlMs: 30 * 86_400_000, maxBytes: 24 * 1024 * 1024 } } });
  const art = (i) => `data:image/svg+xml;utf8,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="200" height="300"><rect width="200" height="300" fill="hsl(${i * 23} 50% 40%)"/></svg>`)}`;
  const work = (i) => ({ id: 900000 + i, idMal: null, title: `عمل الرحلة ${i}`, romaji: `R${i}`, native: `N${i}`, poster: art(i), posterSmall: art(i), banner: null, color: '#886655', genres: ['Action'], country: 'JP', score: 8, popularity: 10, episodes: 24, aired: 24, duration: 24, format: 'TV', status: 'FINISHED', season: 'FALL', year: 2020, next: null, studio: 'S', description: 'قصة الرحلة. '.repeat(30) });
  for (const i of [1, 2]) await store.set('detail', 900000 + i, { ...work(i), relations: [], world: [], characters: [], thumbs: {}, recommendations: [3 - i, 4, 5, 6].map(work) });
}
/** موضع الصفحة واسم عملها في كل إطار من الضغطة. `go`: ما يُضغط في الصفحة، أو لا شيء (زر الرجوع من الجهاز). */
export function watchPlace() {
  const log = (window.__place = []), from = performance.now();
  (function frame() { log.push([Math.round(scrollY), document.querySelector('.page.active h1')?.textContent ?? '', document.documentElement.scrollHeight]); if (performance.now() - from < 2500) requestAnimationFrame(frame); })();
}
const click = (page, selector, text = null) => page.evaluate(([s, t]) => {
  const n = [...document.querySelectorAll(s)].find((x) => x.getBoundingClientRect().width && (!t || x.textContent.trim().startsWith(t)));
  if (!n) throw new Error(`لا يوجد ${s} ${t ?? ''}`);
  n.click();
}, [selector, text]);

/**
 * الانتقال الواحد (31 ديسمبر 2026) في كل إطار من الرحلة كلها: صفحة واحدة على الأكثر شبه شفافة، ولا شيء يطير بين صفحتين، والستار
 * لا يبقى بعد الوصول. ولا لحظة معتمة بين صفحتين (المالك، 1 يناير 2027، بمقطع Nuvio): كانت القديمة تسودّ ثم تظهر الجديدة من السواد، فنزلت الإضاءة
 * إلى العُشر في كل فتح ورجوع وكل إطار في وقته. `darkest` أقل إضاءة رُئيت: ما يُرى من الصفحتين معًا. يُثبَّت مرة بعد تحميل الصفحة، ويُقرأ في آخر الرحلة.
 */
export function watchMotion() {
  const out = window.__motion = { frames: 0, moves: 0, ghosts: 0, flying: 0, darkest: 1 };
  let was = false;
  (function frame() {
    const half = [...document.querySelectorAll('.page.active, .page.page-out')].filter((n) => { const o = Number(getComputedStyle(n).opacity); return o > 0.02 && o < 0.98; }).length;
    const moving = document.querySelector('.page-in, .page-over'), now = Boolean(moving), shade = document.querySelector('.page-veil');
    // الستار قبل صاحبه مباشرة: صفحة، أو طبقة تفتح وتغلق فوق الصفحات (القائمة الجانبية، الموحد)
    const top = !shade || shade.nextElementSibling?.matches('.page') ? moving : shade.nextElementSibling;
    if (shade) { const o = top ? Number(getComputedStyle(top).opacity) : 0; out.darkest = Math.min(out.darkest, Number((o + (1 - o) * (1 - Number(getComputedStyle(shade).opacity))).toFixed(2))); }
    out.frames += 1;
    if (now && !was) out.moves += 1;
    if (half > 1) out.ghosts += 1;
    if (document.querySelector('.jt-air, .page-cover, .eveil__face')) out.flying += 1;
    was = now;
    requestAnimationFrame(frame);
  })();
}
export const readMotion = () => ({ ...window.__motion, left: document.querySelectorAll('.page-veil, .page-in, .page-out, .page-over, .page-under').length });

/** افتح، ارجع، وقارن بما كان قبل الفتح. */
async function round(page, pressBack, name, open, expected = (was) => was) {
  const mark = `${name}-${Date.now()}`, was = await page.evaluate(readScreen, mark);
  await open();
  const there = await page.evaluate(readScreen, null);
  if (JSON.stringify({ ...there, marks: 0 }) === JSON.stringify({ ...was, marks: 0 })) throw new Error(`${name}: لم يُفتح شيء`);
  await pressBack();
  await wait(1200);
  const now = await page.evaluate(readScreen, null), want = expected(was, there);
  const wrong = ['page', 'tab', 'menu', 'drawer', 'note'].filter((k) => now[k] !== want[k]);
  if (Math.abs(now.y - want.y) > 4) wrong.push('y');
  if (want === was && was.nodes && now.marks.filter((m) => m === mark).length < was.nodes) wrong.push('أُعيد رسمها');
  const why = wrong.includes('أُعيد رسمها') ? ` | ${await page.evaluate(whyRebuilt)}` : '';
  if (wrong.length) throw new Error(`${name}: ${wrong.join('، ')}${why} | كان ${JSON.stringify({ ...want, marks: undefined })} وصار ${JSON.stringify({ ...now, marks: undefined })}`);
  return { name, y: now.y };
}

export async function backJourney({ page, pressBack }) {
  const home = () => page.waitForFunction(() => document.querySelector('#home.active'), null, { timeout: 45_000 });
  const back = (name, open, expected) => round(page, pressBack, name, open, expected);
  await page.evaluate(seedHistory, 16);
  await page.evaluate(() => { localStorage.setItem('vantara.section', 'anime'); location.reload(); });
  await wait(1500); await home(); await wait(3000);
  await page.evaluate(watchMotion);
  await page.evaluate(watchRebuilds);
  const done = [];

  done.push(await back('القائمة الجانبية', async () => { await click(page, '.page.active [data-act="openDrawer"]'); await wait(900); }));

  await click(page, '#bottomNav [data-arg="library"]'); await wait(1500);
  await click(page, '#animeLibrary .library-tab', 'آخر المشاهدات'); await wait(900);
  await page.evaluate(() => scrollTo({ top: 520, behavior: 'instant' })); await wait(500);
  const openWork = async () => { await page.evaluate(() => [...document.querySelectorAll('#animeLibrary .an-hc')].find((n) => n.getBoundingClientRect().top > 60).click()); await wait(2500); };
  // ثلاث مرات: الأولى قد تصادف ما يصل بعد الإقلاع، والرجوع واحد في كل مرة
  for (const time of ['', ' ثانية', ' ثالثة']) done.push(await back(`عمل من آخر المشاهدات${time}`, openWork));
  // وبعد خمس دقائق بساعة الجهاز: «منذ دقيقة» صارت «منذ 6 دقائق» في مكانها، والبطاقات هي نفسها. كان تغيّر الدقيقة يعيد بناء المكتبة كلها
  const when = () => page.evaluate(() => document.querySelector('#animeLibrary [data-ref="anime:900001"] .an-hc-when')?.textContent);
  const before = await when();
  done.push(await back('عمل من آخر المشاهدات بعد خمس دقائق', async () => { await openWork(); await page.evaluate(() => { const real = Date.now.bind(Date); window.__clock = real; Date.now = () => real() + 300_000; }); }));
  const after = await when();
  await page.evaluate(() => { Date.now = window.__clock; });
  if (!before || after === before) throw new Error(`نص الوقت لم يتقدّم مع الرجوع: ${before} ← ${after}`);

  await openWork();
  done.push(await back('قائمة المزيد في صفحة العمل', async () => { await click(page, '.page.active .aw-tools [aria-haspopup]'); await wait(700); }));
  await pressBack(); await wait(1200);

  // من عمل إلى عمل يشبهه ثم رجوع (المالك، 1 يناير 2027: «فيها قفزة، ليش ما تحفظ الموضع؟»): الأول كامل في موضعه من أول إطار يُرى فيه
  await page.evaluate(seedDetails);
  await page.evaluate(() => document.querySelector('#animeLibrary [data-ref="anime:900001"]').click()); await wait(3000);
  const left = await page.evaluate(() => { const c = [...document.querySelectorAll('#anime .an-rail .an-card')].find((n) => n.textContent.includes('عمل الرحلة 2')); if (!c) return null; c.scrollIntoView({ block: 'center', behavior: 'instant' }); return Math.round(scrollY); });
  if (!(left > 300)) throw new Error(`عمل الرحلة 2 ليس بين المشابه: ${left}`);
  await wait(500); await page.evaluate(() => [...document.querySelectorAll('#anime .an-rail .an-card')].find((n) => n.textContent.includes('عمل الرحلة 2')).click()); await wait(3000);
  await page.evaluate(watchPlace); await pressBack(); await wait(2600);
  const way = await page.evaluate(() => window.__place), home1 = way.filter(([, title]) => title.endsWith(' 1'));
  if (!home1.length || home1.some(([y]) => Math.abs(y - left) > 4)) throw new Error(`رجع إلى العمل الأول بقفزة: تركه عند ${left} ورُئي عند ${[...new Set(home1.map(([y]) => y))].join('، ')}`);
  done.push({ name: 'من عمل إلى عمل ثم رجوع', y: left });
  // استعادة الموضع تبقى ثلاث ثوانٍ وتقف مع أول لمسة إصبع. الرحلة تضغط بلا لمس، فتنتظرها كي لا تُحسب حركتها على الحذف
  await pressBack(); await wait(3400);

  // الحذف من «آخر المشاهدات» من المكتبة ومن الرئيسية: البطاقة تخفت وتذهب، والموضع لا يتحرك، وما حولها عُقده نفسها
  const forget = async (name, box) => {
    const was = await page.evaluate(async (sel) => {
      const pause = (ms) => new Promise((r) => setTimeout(r, ms)), host = document.querySelector(sel), card = [...host.querySelectorAll('[data-ref]')].find((n) => n.getBoundingClientRect().top > 60 && n.checkVisibility());
      card.scrollIntoView({ block: 'center', behavior: 'instant' }); await pause(300);
      window.__near = [...document.querySelectorAll('.page.active .an-rail, .page.active .library-tab')].filter((n) => !host.contains(n) && !n.contains(host));
      window.__mostY = 0; const y = scrollY; (function frame() { window.__mostY = Math.max(window.__mostY, Math.abs(scrollY - y)); window.__forgetFrame = requestAnimationFrame(frame); })();
      card.querySelector('[aria-label^="خيارات"], .cw-more').click(); await pause(700);
      document.querySelector('#sheetBody .sheet-item[data-key="remove"]').click();
      return card.dataset.ref;
    }, box);
    await wait(1500);
    const now = await page.evaluate(([sel, ref]) => { cancelAnimationFrame(window.__forgetFrame); return { moved: window.__mostY, still: Boolean(document.querySelector(`${sel} [data-ref="${ref}"]`)), rebuilt: window.__near.filter((n) => n.matches('.an-rail') && !n.isConnected).length }; }, [box, was]);
    if (now.moved > 4 || now.still || now.rebuilt) throw new Error(`${name}: ${JSON.stringify(now)}`);
    done.push({ name, y: 0 });
  };
  await forget('حذف من آخر المشاهدات في المكتبة', '#animeLibrary [data-history]');
  await click(page, '#bottomNav [data-arg="home"]'); await wait(1500);
  if (await page.evaluate(() => Boolean(document.querySelector('#animeHome [data-history] [data-ref]')))) await forget('حذف من تابع المشاهدة في الرئيسية', '#animeHome [data-history]');
  await click(page, '#bottomNav [data-arg="library"]'); await wait(1500);

  // رفوف الملف: ثلاثة أعمال إلى المفضلة والقائمة من ⋮ البطاقة، كما يضيفها المستخدم
  await page.evaluate(async () => {
    const pause = (ms) => new Promise((r) => setTimeout(r, ms));
    for (const i of [0, 1, 2]) for (const key of ['favorite', 'list']) {
      document.querySelectorAll('#animeLibrary .an-hc .cw-more')[i].click(); await pause(500);
      document.querySelector(`#sheetBody .sheet-item[data-key="${key}"]`).click(); await pause(500);
    }
  });

  await click(page, '#bottomNav [data-arg="settings"]'); await wait(1200);
  done.push(await back('فئة من الإعدادات', async () => { await click(page, '.page.active .sg-row, .page.active .setting', 'الإشعارات'); await wait(1200); }));
  done.push(await back('ملفي من الإعدادات', async () => { await page.evaluate(() => document.querySelector('[data-act="drawerNavigate"][data-arg="profile"]').click()); await wait(1800); }));

  // الملف: تبديل القسم والرجوع إليه لا يبني غلافًا، وشرح القفل يُغلق وحده
  await page.evaluate(() => document.querySelector('[data-act="drawerNavigate"][data-arg="profile"]').click()); await wait(1800);
  const kept = await page.evaluate(async () => {
    const pause = (ms) => new Promise((r) => setTimeout(r, ms)), tabs = [...document.querySelectorAll('.pf-tab')], cards = () => [...document.querySelectorAll('.pf-pane:not(.pf-off) .pf-card')];
    if (tabs.length < 2) return { tabs: tabs.length };
    const was = cards();
    tabs[1].click(); await pause(900); const other = document.querySelector('.pf-tab.is-on') === tabs[1];
    tabs[0].click(); await pause(900);
    return { tabs: tabs.length, other, same: was.length > 0 && cards().every((n, i) => n === was[i]) };
  });
  if (!(kept.tabs > 1 && kept.other && kept.same)) throw new Error(`تبويبات الملف: ${JSON.stringify(kept)}`);
  if (await page.evaluate(() => Boolean(document.querySelector('.pf-seal')))) done.push(await back('شرح القفل', async () => { await click(page, '.pf-seal'); await wait(700); }));
  await wait(900);
  const motion = await page.evaluate(readMotion);
  if (!motion.moves || motion.ghosts || motion.flying || motion.left) throw new Error('الانتقال ليس واحدًا: ' + JSON.stringify(motion));
  if (motion.darkest < 0.6) throw new Error('الشاشة تعتم بين صفحتين: ' + JSON.stringify(motion));
  done.push({ name: 'الانتقال الواحد', ...motion });
  return { done, kept };
}
