/**
 * رحلات أول دقيقة داخل WebView الحقيقي: جدار الترحيب، و«اختر فانتاراك». دوال تعمل داخل الصفحة وترجع ما يراه الشخص، لا ما
 * نفّذه الكود. لا تترك أثرًا: المظهر يرجع كما كان، والتطبيق يبقى واقفًا على الترحيب للرحلات بعدها.
 */

/** الجدار: انتهى الدخول من الشعار، والأغلفة مفكوكة وظاهرة فوق الكلام، والأعمدة تمشي، ولا أفقي زائد. */
export async function readWelcomeWall() {
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const began = performance.now();
  while (document.querySelector('.vwel__cover') && performance.now() - began < 12_000) await wait(100);
  const introMs = Math.round(performance.now() - began);
  // لا صور محزومة تسد الجدار: أغلفته من الشبكة، ومن أول تشغيل قد تتأخر
  const loaded = () => [...document.querySelectorAll('.eworld__tile.is-in img')].length;
  while (loaded() < 3 && performance.now() - began < 25_000) await wait(150);
  const artMs = Math.round(performance.now() - began);
  await wait(900);
  const line = document.querySelector('.vwel__brand')?.getBoundingClientRect().top ?? 0;
  const art = [...document.querySelectorAll('.eworld__tile img')].filter((img) => {
    const r = img.getBoundingClientRect();
    const w = Math.min(r.right, innerWidth) - Math.max(r.left, 0), h = Math.min(r.bottom, line) - Math.max(r.top, 0);
    return img.complete && img.naturalWidth > 0 && Number(getComputedStyle(img).opacity) > 0.5 && w > 40 && h > 40;
  });
  const track = document.querySelector('.eworld__track');
  const at = () => (track ? getComputedStyle(track).transform : '');
  const before = at();
  await wait(700);
  return {
    title: document.querySelector('.vwel__eyebrow')?.innerText.replace(/\s+/g, ' ').trim(), face: [...document.fonts].some((f) => f.family.includes('Vantara Display') && f.status === 'loaded'),
    introMs, artMs, made: [...document.querySelectorAll('.eworld img')].filter((i) => i.src.includes('/v35/demo/')).length, cover: Boolean(document.querySelector('.vwel__cover, .vwel__boot')), art: art.length, wall: Boolean(document.querySelector('.eworld__track')),
    moving: at() !== before, reduced: matchMedia('(prefers-reduced-motion: reduce)').matches, wide: document.documentElement.scrollWidth - innerWidth, screen: innerHeight, line: Math.round(line),
  };
}

/** ثلاثة أسئلة بضغطات حقيقية على الأزرار، والمعاينة ظاهرة ومختلفة في كل سؤال، ثم يذوب ولا يبقى شيء. */
export async function runChooser() {
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const until = async (ok, ms) => { const t = performance.now(); while (!ok() && performance.now() - t < ms) await wait(60); return ok(); };
  const KEY = 'vantara.appearance.v1', ONCE = 'vantara.choose.v1';
  const kept = [localStorage.getItem(KEY), localStorage.getItem(ONCE)];
  const seen = (n) => { const r = n?.getBoundingClientRect(); if (!r?.width) return false; const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return Boolean(hit && (n === hit || n.contains(hit))); };
  const { chooseLook } = await import('/screens/choose-look.js');
  const out = { steps: [], tries: 0 };
  let done = null;
  // جهاز لم يجهّز المعاينة في ست ثوانٍ يذهب إلى الرئيسية بلا أثر (READY_MS): هذا مقبول في أول مرة على محاكٍ بارد، لا دائمًا
  while (!out.live && out.tries < 3) {
    out.tries += 1;
    const began = performance.now();
    done = chooseLook({ section: 'manga' });
    let ended = false;
    void done.then(() => { ended = true; });
    await until(() => document.querySelector('.vchoose.is-live') || ended, 12_000);
    out.live = Boolean(document.querySelector('.vchoose.is-live'));
    out.readyMs = Math.round(performance.now() - began);
    if (!out.live && ended) (await done)?.leave();
    if (!out.live) await wait(1500);
  }
  for (const pick of [0, 1, 0]) {
    if (!out.live) break;
    await wait(1100);
    // متى يرى الفن في المعاينة بعد كل سؤال: يُقاس ويُسجَّل، وإن لم يظهر في أربع ثوانٍ تسقط الرحلة
    const asked = performance.now();
    const drawn = () => [...(document.querySelector('.vchoose iframe')?.contentDocument?.images ?? [])].filter((i) => i.complete && i.naturalWidth && i.getBoundingClientRect().width > 100 && i.getBoundingClientRect().top < innerHeight).length;
    await until(() => drawn() > 0, 4000);
    const image = drawn(), artMs = Math.round(performance.now() - asked);
    const options = [...document.querySelectorAll('.vchoose__opt')];
    const question = document.querySelector('.vchoose__q').textContent;
    out.steps.push({ question, image, artMs, options: options.map((b) => ({ seen: seen(b), height: Math.round(b.getBoundingClientRect().height) })), skip: seen(document.querySelector('.vchoose__skip')) });
    options[pick].click();
    await until(() => document.querySelector('.vchoose__q')?.textContent !== question || out.steps.length === 3, 4000);
  }
  if (!out.live) document.querySelector('.vchoose__skip')?.click();
  const chooser = await done;
  out.saved = JSON.parse(localStorage.getItem(KEY) ?? '{}');
  chooser.leave();
  await until(() => !document.querySelector('.vchoose'), 5000);
  out.left = document.querySelectorAll('.vchoose, .lp-frame').length;
  for (const [i, k] of [KEY, ONCE].entries()) { if (kept[i] === null) localStorage.removeItem(k); else localStorage.setItem(k, kept[i]); }
  return out;
}

/** شاشة الترحيب لمن جاءها وحسابه مفتوح: زر الرجوع إليه، ومن يستقبل اللمسة في وسطه (كان جسم الشاشة يغطيه). */
export async function mountReturn() {
  const { screenWelcome } = await import('/screens/welcome.js');
  const stage = document.createElement('div');
  stage.id = 'returnStage';
  stage.style.cssText = 'position:fixed;inset:0;z-index:2147483000;background:#000';
  window.__returned = 0;
  stage.append(screenWelcome({ onServer() {}, onLocal() {}, onRestore() {}, activeSession: { displayName: 'مجرّب', avatarKey: null }, onResumeActive: () => { window.__returned += 1; } }));
  document.body.append(stage);
  await new Promise((r) => setTimeout(r, 1500));
  const b = stage.querySelector('.gate__resume'), r = b.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2, hit = document.elementFromPoint(x, y);
  // الصفحة تبدأ تحت شريط الحالة: موضع اللمسة على الشاشة = موضعها في الصفحة + ارتفاعه
  return { x, y: y + Math.max(0, screen.height - innerHeight), dpr: devicePixelRatio, height: Math.round(r.height), mine: b.contains(hit), hit: String(hit?.className ?? '') };
}
