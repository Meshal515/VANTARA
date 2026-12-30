// عين المستخدم (VANTARA Motion System): أدوات حكم مشتركة بين Chromium (motion-stress.mjs) وWebView أندرويد
// الحقيقي على المحاكي (tools/apk-journeys/run.mjs). «ظاهر» = في الشاشة بحجم، بلا display:none ولا
// content-visibility:hidden فوقه، visibility ظاهرة، شفافية فعلية ≥ 0.5، صورة مفكوكة، لا شيء يغطيه، وبكسلات الشاشة
// في مكان الصورة الرئيسية مرسومة وتشبه الصورة نفسها.
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export const PIXEL_TOLERANCE = Number(process.env.PIXEL_TOLERANCE ?? 45);
/** كم مرة تُركت مقارنة اللون لأن الصورة من نطاق آخر (يُذكر في نتيجة الرحلة). */
export const pixelNotes = { judged: 0, crossOriginColourSkipped: 0 };
/** أدوات تُحقن في الصفحة: الحكم بعين المستخدم. */
export const PROBES = () => {
  window.__seen = (el) => {
    if (!el || !el.isConnected) return 'detached';
    const r = el.getBoundingClientRect();
    if (r.width < 2 || r.height < 2) return 'zero-size';
    if (r.bottom <= 0 || r.top >= innerHeight || r.right <= 0 || r.left >= innerWidth) return 'off-screen';
    let opacity = 1;
    for (let n = el; n && n.nodeType === 1; n = n.parentElement) {
      const c = getComputedStyle(n);
      if (c.display === 'none') return `display:none on ${n.id || n.className}`;
      if (c.contentVisibility === 'hidden') return `content-visibility:hidden on ${n.id || n.className}`;
      opacity *= Number(c.opacity);
    }
    if (getComputedStyle(el).visibility !== 'visible') return 'visibility';
    if (opacity < 0.5) {
      // أين ضاعت الشفافية: العنصر وأول سلف شفّاف (يُقرأ في الفشل بدل التخمين)
      let who = '';
      for (let n = el; n && n.nodeType === 1; n = n.parentElement) { const o = Number(getComputedStyle(n).opacity); if (o < 0.99) { who = `${n.tagName.toLowerCase()}.${String(n.className).trim().split(/\s+/).slice(0, 3).join('.')}=${o}`; break; } }
      const r2 = el.getBoundingClientRect();
      return `effective opacity ${opacity.toFixed(2)} on ${el.tagName.toLowerCase()}.${String(el.className).trim().split(/\s+/).slice(0, 3).join('.')} [${[r2.left, r2.top, r2.width, r2.height].map(Math.round).join(',')}] (${who})`;
    }
    if (el.tagName === 'IMG' && !(el.complete && el.naturalWidth > 0)) return 'image not decoded';
    const xs = [0.5, 0.3, 0.7], ys = [0.5, 0.3, 0.7];
    for (const fx of xs) for (const fy of ys) {
      const x = Math.min(Math.max(r.left + r.width * fx, 1), innerWidth - 1);
      const y = Math.min(Math.max(r.top + r.height * fy, 1), innerHeight - 1);
      const top = document.elementFromPoint(x, y);
      if (top && (top === el || el.contains(top))) return 'ok';
      // صورة لا تستقبل اللمس (pointer-events:none) يعيد الفحص حاويتها هي: الأب لا يغطي ابنه، فهذا ليس حجبًا
      if (top && top.contains(el) && getComputedStyle(el).pointerEvents === 'none' && top.closest('button, a, [role="button"], li, figure') === top) return 'ok';
    }
    const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    return `covered by ${top?.tagName}#${top?.id}.${String(top?.className).slice(0, 40)}`;
  };
  // بنر يغوص مع التمرير (depth.js، animation-timeline: scroll): نازلٌ عنه يرى ما تحته، فلا يُحكم على صورة تغيب بموضع
  // الإصبع. في أعلى الصفحة لا شيء من هذا: البنر نفسه هو الذي يُحكم عليه، كاملًا
  window.__sinking = (n, root) => {
    if (scrollY < 8) return false;
    for (let p = n; p && p !== root; p = p.parentElement) {
      if (Number(getComputedStyle(p).opacity) < 0.9 && p.getAnimations().some((x) => x.timeline && !(x.timeline instanceof DocumentTimeline))) return true;
    }
    return false;
  };
  /**
   * الصورة الرئيسية الآن داخل `root`: أكبر صورة على الشاشة ليست زخرفة (خلفية محيطة مُعلَّمة aria-hidden، أو
   * غلاف جانبي في دوّارة باهت عمدًا). هي ما تقع عليه العين أولًا، فيجب أن تُرى فعلًا.
   */
  window.__firstArt = (root) => {
    const area = (i) => { const r = i.getBoundingClientRect(); const w = Math.min(r.right, innerWidth) - Math.max(r.left, 0); const h = Math.min(r.bottom, innerHeight - 140) - Math.max(r.top, 60); return w > 40 && h > 40 ? w * h : 0; };
    // زخرفة: مُعلَّمة لقارئ الشاشة، أو خلفية محيطة/ضبابية في اسم الصورة نفسها أو حاويتها (ah-art-amb، mg-amb)
    const decorative = (i) => i.closest('[aria-hidden="true"], [role="presentation"]') || /amb|blur|backdrop|bg\b/.test(`${i.className} ${i.parentElement?.className}`);
    // طبقة بديلة غير نشطة: سلف شفّاف (أقل من 0.05) له أخ ظاهر (بنر بطبقتي «ملصق» و«خلفية» يُظهر إحداهما). إن كانت كل
    // الطبقات شفافة فلا تُستثنى، فيفشل الحكم كما يجب.
    const covers = (a, b) => { const w = Math.min(a.right, b.right) - Math.max(a.left, b.left); const h = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top); return w > 0 && h > 0 && (w * h) / Math.min(a.width * a.height, b.width * b.height) > 0.6; };
    const inactiveAlt = (i) => {
      // من الحاوية لا من الصورة نفسها: غلاف شفّاف بجانبه نص ظاهر عطلٌ يجب أن يُرى، لا طبقة بديلة
      for (let n = i.parentElement; n && n !== root; n = n.parentElement) {
        if (Number(getComputedStyle(n).opacity) < 0.05) {
          const r = n.getBoundingClientRect();
          return [...(n.parentElement?.children ?? [])].some((sib) => sib !== n && Number(getComputedStyle(sib).opacity) >= 0.5 && covers(r, sib.getBoundingClientRect()));
        }
      }
      return false;
    };
    const list = [...(root?.querySelectorAll('img') ?? [])].filter((i) => !decorative(i) && !inactiveAlt(i) && area(i) > 0 && !window.__sinking(i, root)).sort((a, b) => area(b) - area(a));
    const top = list[0];
    if (!top) return (window.__art = null);
    // طبقات تلاشٍ متراكبة في المكان نفسه (بنر يبدّل صورته): العين ترى أوضحها. إن كانت كلها خفية يفشل الحكم كما يجب.
    // «المكان نفسه» = تداخل كبير (أكثر من 60% من الأصغر): طبقة تنتظر الدخول قد تكون مكبّرة قليلًا (تقريب بطيء)
    const r0 = top.getBoundingClientRect();
    const overlap = (r) => { const w = Math.min(r.right, r0.right) - Math.max(r.left, r0.left); const h = Math.min(r.bottom, r0.bottom) - Math.max(r.top, r0.top); return w > 0 && h > 0 ? (w * h) / Math.min(r.width * r.height, r0.width * r0.height) : 0; };
    // طبقة من المقاس نفسه: شعار العمل فوق بنره ليس بديلًا عنه (كان يُحكم على الشعار وحده والبنر باهت خلفه)
    const same = list.filter((i) => area(i) > area(top) * 0.4 && overlap(i.getBoundingClientRect()) > 0.6);
    const shown = (i) => { let o = 1; for (let n = i; n && n.nodeType === 1; n = n.parentElement) o *= Number(getComputedStyle(n).opacity); return o; };
    window.__art = same.sort((a, b) => shown(b) - shown(a))[0];
    return window.__art;
  };
  /** بلا صورة رئيسية على الشاشة (موضع تمرير كله نصوص): أول عنوان أو نص ظاهر في المنطقة يُحكم عليه بالعين نفسها. */
  window.__firstText = (root) => [...(root?.querySelectorAll('h1, h2, h3, b, strong, p') ?? [])].find((n) => {
    const r = n.getBoundingClientRect();
    return n.textContent.trim().length > 1 && r.width > 20 && r.height > 8 && r.top > 70 && r.bottom < innerHeight - 140 && !window.__sinking(n, root);
  }) ?? null;
  /** بُعد مركز تحديد الشريط عن مركز أيقونة الزر النشط (px). 0 إن لا تحديد ظاهر. */
  window.__indicatorOff = () => {
    const d = document.getElementById('bottomNav'); const ind = d?.querySelector(':scope > .dock-ind'); const nav = d?.querySelector('.nav.active');
    if (!ind || !nav || Number(getComputedStyle(ind).opacity) < 0.5) return 0;
    const ir = ind.getBoundingClientRect(); const ic = (nav.querySelector('.icon, .dock-local-avatar') ?? nav).getBoundingClientRect();
    return Math.abs((ir.left + ir.width / 2) - (ic.left + ic.width / 2));
  };
  /** من يملك كل نقطة من شبكة على الشاشة (تحت الترويسة وفوق الشريط). */
  window.__owners = () => {
    const out = [];
    for (let x = 20; x < innerWidth; x += Math.max(60, innerWidth / 8)) for (let y = 120; y < innerHeight - 140; y += 90) {
      const n = document.elementFromPoint(x, y);
      out.push(n?.closest('.home-view')?.id ?? n?.closest('.page')?.id ?? n?.tagName ?? null);
    }
    return out;
  };
  /** بقايا حركة: أي أثر لانتقال انتهى. */
  window.__leftovers = () => {
    const out = [];
    for (const sel of ['.layering', '.layer-dim', '.page-out', '.page-in', '.page-leaving', '.section-page-layer', '.dock-animating']) if (document.querySelector(sel)) out.push(sel);
    for (const v of document.querySelectorAll('.home-view')) if (v.style.transform || v.style.opacity || v.style.zIndex) out.push(`inline style on #${v.id}`);
    for (const p of document.querySelectorAll('.page')) if (p.style.position || p.style.opacity || p.style.transform) out.push(`inline style on page #${p.id}`);
    return out;
  };
  /** لون الصورة نفسها (متوسط بكسلاتها كما رُسمت بحجمها المعروض) — للمقارنة بما ظهر على الشاشة فعلًا. */
  window.__pixels = async (b64, el) => {
    const stat = (data) => { let r = 0, g = 0, b = 0; const n = data.length / 4; for (let i = 0; i < data.length; i += 4) { r += data[i]; g += data[i + 1]; b += data[i + 2]; } r /= n; g /= n; b /= n; let v = 0; for (let i = 0; i < data.length; i += 4) v += (data[i] - r) ** 2 + (data[i + 1] - g) ** 2 + (data[i + 2] - b) ** 2; return { mean: [r, g, b], std: Math.sqrt(v / n / 3) }; };
    const shot = await createImageBitmap(await (await fetch(`data:image/png;base64,${b64}`)).blob());
    const c1 = new OffscreenCanvas(shot.width, shot.height); const x1 = c1.getContext('2d'); x1.drawImage(shot, 0, 0);
    const screen = stat(x1.getImageData(0, 0, shot.width, shot.height).data);
    const r = el.getBoundingClientRect();
    const c2 = new OffscreenCanvas(Math.max(1, Math.round(r.width)), Math.max(1, Math.round(r.height))); const x2 = c2.getContext('2d');
    x2.fillStyle = getComputedStyle(document.body).backgroundColor || '#000'; x2.fillRect(0, 0, c2.width, c2.height);
    // مثل object-fit: cover (أغلب الأغلفة): الصورة تملأ الصندوق مقصوصة من الوسط
    const k = Math.max(c2.width / el.naturalWidth, c2.height / el.naturalHeight);
    const w = el.naturalWidth * k, h = el.naturalHeight * k;
    x2.drawImage(el, (c2.width - w) / 2, (c2.height - h) / 2, w, h);
    // صورة من نطاق آخر بلا CORS (أغلفة المصادر في التطبيق الحقيقي) تمنع قراءة بكسلاتها: يبقى حكم «رُسم شيء فعلًا»
    // من الشاشة نفسها، وتُترك مقارنة اللون (يُقال ذلك في النتيجة، لا يُخفى)
    let image;
    try { image = stat(x2.getImageData(0, 0, c2.width, c2.height).data); } catch { return { screen, image: null, dist: 0, crossOrigin: true }; }
    // البنر السينمائي يذوب أسفله في الصفحة (تصميم معتمد): متوسط الصندوق كله أغمق من الصورة. فيُقارن كل شريط أفقي بمثله،
    // ويكفي أن يطابق ربعٌ كامل من الصورة. صورة غير صحيحة أو باهتة أو سوداء لا يطابق منها شريط.
    const top = Math.max(0, -r.top), bands = [];
    for (let k = 0; k < 4; k += 1) {
      const h = Math.floor(shot.height / 4), y = k * h;
      if (h < 8) break;
      const a = stat(x1.getImageData(0, y, shot.width, h).data).mean;
      const b = stat(x2.getImageData(Math.max(0, Math.round(-r.left)), Math.min(c2.height - 1, Math.round(top) + y), Math.min(shot.width, c2.width), Math.max(1, Math.min(h, c2.height - Math.round(top) - y))).data).mean;
      bands.push(Math.hypot(...a.map((m, i) => m - b[i])));
    }
    const dist = Math.min(Math.hypot(...screen.mean.map((m, i) => m - image.mean[i])), ...bands);
    return { screen, image, dist };
  };
  window.__frames = () => { const f = []; let last = performance.now(); let on = true; const tick = (t) => { f.push(t - last); last = t; if (on) requestAnimationFrame(tick); }; requestAnimationFrame(tick); return () => { on = false; return f.slice(1); }; };
};

export const stats = (f) => { const s = [...f].sort((a, b) => a - b); return { max: Math.round(s.at(-1) ?? 0), p95: Math.round(s[Math.floor(s.length * 0.95)] ?? 0), n: f.length }; };

/** انتظر حتى يتحقق ما يراه المستخدم أو تنتهي المهلة؛ يعيد آخر سبب فشل. */
export async function until(page, fn, arg, ms = 2500) {
  const t0 = Date.now(); let last;
  while (Date.now() - t0 < ms) {
    last = await page.evaluate(fn, arg);
    if (last === 'ok') { last = await painted(page); if (last === 'ok') return { ok: true, ms: Date.now() - t0 }; }
    await sleep(60);
  }
  return { ok: false, why: last, ms: Date.now() - t0 };
}

/**
 * البكسلات: ما على الشاشة في مكان الصورة الرئيسية رُسم فعلًا (ليس لونًا واحدًا) ويشبه الصورة نفسها (متوسط اللون
 * قريب). يكشف ما لا يكشفه الكود: صورة «محمّلة» لا تُرسم، أو باهتة تحت طبقة، أو غير التي يُفترض.
 */
export async function painted(page) {
  const art = await page.evaluateHandle(() => window.__art);
  const box = await art.evaluate((el) => { if (!el) return null; const r = el.getBoundingClientRect(); const x = Math.max(0, r.left), y = Math.max(0, r.top); return { x, y, width: Math.min(r.right, innerWidth) - x, height: Math.min(r.bottom, innerHeight) - y }; });
  if (!box) return 'ok'; // لا صورة رئيسية في هذه الحالة: الحكم السابق كافٍ
  if (box.width < 8 || box.height < 8) return 'art box too small to see';
  const b64 = (await page.screenshot({ clip: box, animations: 'allow' })).toString('base64');
  const r = await page.evaluate(({ b64, el }) => window.__pixels(b64, el), { b64, el: art });
  if (r.screen.std < 6) return `nothing painted where the art is (screen std ${r.screen.std.toFixed(1)})`;
  pixelNotes.judged += 1;
  if (r.crossOrigin) pixelNotes.crossOriginColourSkipped += 1;
  if (r.dist > PIXEL_TOLERANCE) return `screen does not look like the art (colour distance ${r.dist.toFixed(0)} > ${PIXEL_TOLERANCE})`;
  return 'ok';
}

/** حالة الرئيسية بعد الاستقرار على قسم: هو وحده ظاهر ومُلامس، وغلافه الأول يُرى فعلًا. */
export const homeSettled = (section) => {
  const v = document.getElementById(`${section}Home`);
  if (document.querySelector('.v35')?.dataset.section !== section) return `data-section is ${document.querySelector('.v35')?.dataset.section}`;
  if (!document.getElementById('home')?.classList.contains('active')) return 'home not active';
  const left = window.__leftovers(); if (left.length) return `leftovers ${left.join(',')}`;
  for (const id of ['mangaHome', 'animeHome', 'cinemaHome']) {
    if (id === v.id) continue;
    const o = document.getElementById(id);
    const r = o.getBoundingClientRect(); const c = getComputedStyle(o);
    if (r.right > 0 && r.left < innerWidth && Number(c.opacity) > 0.01 && c.visibility === 'visible' && c.contentVisibility !== 'hidden') return `#${id} is on screen and visible`;
  }
  // تحديد الشريط ظاهر فعلًا بعد الاستقرار (كان يختفي فجأة ويعود متأخرًا)، وعلى الوجهة الحالية
  const ind = document.querySelector('#bottomNav > .dock-ind');
  if (ind && getComputedStyle(document.getElementById('bottomNav')).display !== 'none') {
    const before = Number(getComputedStyle(ind, '::before').opacity);
    if (Number(getComputedStyle(ind).opacity) * before < 0.99) return `bar selection not shown (opacity ${(Number(getComputedStyle(ind).opacity) * before).toFixed(2)})`;
  }
  const off = window.__indicatorOff();
  if (off > 2.5) return `bar selection ${off.toFixed(1)}px off its button (tilted)`;
  const wrong = window.__owners().filter((o) => o && /Home$/.test(o) && o !== v.id);
  if (wrong.length) return `touch reaches ${wrong[0]}`;
  const art = window.__firstArt(v);
  if (art) return window.__seen(art);
  const text = window.__firstText(v);
  return text ? window.__seen(text) : 'nothing on screen in the section';
};

export const workSettled = ({ page }) => {
  const el = document.getElementById(page);
  if (!el?.classList.contains('active')) return `#${page} not active`;
  const left = window.__leftovers(); if (left.length) return `leftovers ${left.join(',')}`;
  const home = window.__owners().filter((o) => o && (o === 'home' || /Home$/.test(o)));
  if (home.length) return `touch reaches the home page behind the work (${home[0]})`;
  // الرئيسية النائمة خلف العمل لا تضيف تمريرًا: الطول نفسه لو أُخفيت تمامًا
  const homePage = document.getElementById('home');
  const withHome = document.documentElement.scrollHeight;
  homePage.style.setProperty('display', 'none', 'important');
  const without = document.documentElement.scrollHeight;
  homePage.style.removeProperty('display');
  if (withHome - without > 2) return `the home page behind the work adds ${withHome - without}px of scroll`;
  const art = window.__firstArt(el);
  const title = el.querySelector('h1, .aw-title, .cn-title, .mw-title');
  const text = art ? null : window.__firstText(el);
  const a = art ? window.__seen(art) : text ? window.__seen(text) : 'nothing on screen in the work';
  if (a !== 'ok') return `art: ${a}`;
  return title ? window.__seen(title) === 'ok' || title.getBoundingClientRect().top > innerHeight ? 'ok' : `title: ${window.__seen(title)}` : 'ok';
};

/**
 * الصفحات العادية (الإضافات، الإعدادات، مكتبتي، الموجز، الإشعارات): الصفحة المفتوحة ظاهرة وكل لمسة في الشاشة تصلها هي،
 * ولا شيء خلفها (الرئيسية النائمة) يمسك اللمس. كان صندوق الرئيسية النائمة فوق هذه الصفحات فلا يستجيب قسم الإضافات
 * (بلاغ المالك)، واختبار صفحات العمل وحده لم يكشفه.
 */
export const pageSettled = () => {
  window.__art = null; // الحكم هنا بالنص؛ لا تُفحص بكسلات صورة من شاشة سابقة
  const active = [...document.querySelectorAll('.page.active')];
  if (active.length !== 1 || active[0].id === 'home') return `active pages: ${active.map((p) => p.id).join(',') || 'none'}`;
  const page = active[0];
  const left = window.__leftovers(); if (left.length) return `leftovers ${left.join(',')}`;
  const behind = window.__owners().filter((o) => o && (o === 'home' || /Home$/.test(o)));
  if (behind.length) return `touch reaches ${behind[0]} behind #${page.id}`;
  const c = document.elementFromPoint(innerWidth / 2, Math.min(innerHeight / 2, 200));
  if (!c || !(page.contains(c) || c.closest('.drawer, .header, #bottomNav, .y-root, .y-layer'))) return `centre touch reaches ${c?.tagName}.${String(c?.className).slice(0, 30)} not #${page.id}`;
  const text = window.__firstText(page);
  return text ? window.__seen(text) : 'nothing on screen in the page';
};

/** كل صورة ظاهرة داخل حاويتها: صورة أكبر من إطارها (حاوية غير موضوعة لصورة بموضع مطلق) تغطي الشاشة. */
export const imagesContained = (sel) => {
  const root = document.querySelector(sel);
  if (!root) return `${sel} not open`;
  let judged = 0;
  for (const img of root.querySelectorAll('img')) {
    const r = img.getBoundingClientRect(); const box = img.parentElement.getBoundingClientRect();
    if (r.width < 2 || !(img.complete && img.naturalWidth > 0) || Number(getComputedStyle(img).opacity) < 0.5) continue;
    judged += 1;
    if (r.width > box.width + 2 || r.height > box.height + 2) return `image ${Math.round(r.width)}x${Math.round(r.height)} overflows its ${String(img.parentElement.className).trim().split(/\s+/)[0]} (${Math.round(box.width)}x${Math.round(box.height)})`;
  }
  // لا حكم قبل أن تظهر صورة فعلًا: قبل التحميل كلها شفافة، فلا يُعدّ ذلك نجاحًا
  return judged ? 'ok' : 'no visible image yet';
};
