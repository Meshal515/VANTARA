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
  await wait(900);
  const line = document.querySelector('.vwel__brand')?.getBoundingClientRect().top ?? 0;
  const art = [...document.querySelectorAll('.eworld__tile img, .eworld__scene.is-on img')].filter((img) => {
    const r = img.getBoundingClientRect();
    const w = Math.min(r.right, innerWidth) - Math.max(r.left, 0), h = Math.min(r.bottom, line) - Math.max(r.top, 0);
    return img.complete && img.naturalWidth > 0 && Number(getComputedStyle(img).opacity) > 0.5 && w > 40 && h > 40;
  });
  const track = document.querySelector('.eworld__track, .eworld__scene.is-on img');
  const at = () => (track ? getComputedStyle(track).transform : '');
  const before = at();
  await wait(700);
  return {
    introMs, cover: Boolean(document.querySelector('.vwel__cover, .vwel__boot')), art: art.length, wall: Boolean(document.querySelector('.eworld__track')),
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
  const began = performance.now();
  const done = chooseLook({ section: 'manga' });
  const out = { steps: [] };
  out.live = await until(() => document.querySelector('.vchoose.is-live'), 15_000).then(Boolean);
  out.readyMs = Math.round(performance.now() - began);
  for (const pick of [0, 1, 0]) {
    if (!out.live) break;
    await wait(1100);
    const doc = document.querySelector('.vchoose iframe')?.contentDocument;
    const image = [...(doc?.images ?? [])].filter((i) => i.complete && i.naturalWidth && i.getBoundingClientRect().width > 100 && i.getBoundingClientRect().top < innerHeight).length;
    const options = [...document.querySelectorAll('.vchoose__opt')];
    const question = document.querySelector('.vchoose__q').textContent;
    out.steps.push({ question, image, options: options.map((b) => ({ seen: seen(b), height: Math.round(b.getBoundingClientRect().height) })), skip: seen(document.querySelector('.vchoose__skip')) });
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
