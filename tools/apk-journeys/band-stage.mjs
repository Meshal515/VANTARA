/**
 * رحلة «الغلاف بنرًا» (31 ديسمبر 2026) على صفحة العمل الحقيقية بشكل «الملف»: عمل بلا بنر رسمي يُرى غلافه حادًا بعرض الشاشة، ورأس صاحبه
 * داخل النافذة وفوق ما يذوب منها، ولا طبقة ضباب. وعمل محفوظ له بنر يُرى بنره. الغلاف يُرسم هنا: لا شبكة ولا صورة أحد.
 */
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
/** غلاف طولي: رأس في الربع الثاني، واسم مكتوب أسفله. ويُحفظ قرارًا لأول بطاقة، كما يحفظه التطبيق بعد أن يفوز غلاف المصدر. */
export async function plantBand(wide) {
  const card = document.querySelector('.page.active .work-card'), ref = String(card._work.id), c = document.createElement('canvas'), g = c.getContext('2d');
  c.width = wide ? 1600 : 480; c.height = wide ? 600 : 720;
  g.fillStyle = '#26324a'; g.fillRect(0, 0, c.width, c.height);
  g.fillStyle = '#ebbea0'; g.beginPath(); g.arc(c.width / 2, wide ? 300 : 290, 78, 0, 7); g.fill();
  g.fillStyle = '#241a18'; for (const x of [-30, 30]) { g.beginPath(); g.arc(c.width / 2 + x, wide ? 290 : 280, 9, 0, 7); g.fill(); }
  g.fillStyle = '#fff'; g.font = '900 74px sans-serif'; if (!wide) for (const y of [600, 680]) g.fillText('TITLE TITLE', 8, y);
  const url = c.toDataURL('image/jpeg', 0.9), { patchAppearance } = await import('/v35/appearance.js');
  globalThis.sessionStorage.setItem('journey.band', JSON.stringify({ art: localStorage.getItem('vantara.art.v1'), look: localStorage.getItem('vantara.appearance.v1') }));
  patchAppearance((a) => ({ ...a, style: { ...(a.style ?? {}), manga: 'profile' } }));
  await new Promise((r) => setTimeout(r, 500)); // الكتابة المؤجلة للقرارات انتهت
  const all = JSON.parse(localStorage.getItem('vantara.art.v1') ?? '{}');
  all[ref] = { cover: url, banner: url, wide, w: wide ? 480 : c.width, h: wide ? 720 : c.height, bw: c.width, bh: c.height, asked: Date.now() };
  localStorage.setItem('vantara.art.v1', JSON.stringify(all));
  return ref;
}
export function openBand(ref) { const c = [...document.querySelectorAll('.page.active .work-card')].find((n) => String(n._work?.id) === ref); (c.querySelector('button, a') ?? c).click(); }
export function readBand() {
  const img = document.querySelector('#detailBanner'), box = img?.closest('.mw-ban'), r = box?.getBoundingClientRect();
  if (!r) return null;
  const y = Number(box.style.getPropertyValue('--ban-y')), k = r.width / (img.naturalWidth || 1), room = img.naturalHeight * k - r.height, head = [(290 - 78) * k - y * room, (290 + 78) * k - y * room];
  const fog = [...box.querySelectorAll('img')].filter((n) => /blur/.test(getComputedStyle(n).filter) && n.checkVisibility({ opacityProperty: true })).length;
  return { look: document.querySelector('#detail').dataset.look, cls: box.className, opacity: Number(getComputedStyle(img).opacity), drawn: img.complete && img.naturalWidth > 0, full: Math.round(img.getBoundingClientRect().width) >= Math.round(r.width) - 1, y, head: head.map(Math.round), height: Math.round(r.height), fog };
}
export function clearBand() {
  const kept = JSON.parse(globalThis.sessionStorage.getItem('journey.band') ?? 'null');
  for (const [key, was] of [['vantara.art.v1', kept?.art], ['vantara.appearance.v1', kept?.look]]) if (was == null) localStorage.removeItem(key); else localStorage.setItem(key, was);
}
/** `home`: يرجع صفحةً على رئيسية المانجا وبطاقاتها جاهزة (بعد إعادة تحميل). */
export async function coverBand({ home }) {
  const out = {}, bad = [];
  for (const [name, wide] of [['بلا بنر', false], ['له بنر', true]]) {
    let page = await home();
    const ref = await page.evaluate(plantBand, wide);
    await page.reload(); page = await home();
    await page.evaluate(openBand, ref); await wait(2600);
    const r = out[name] = await page.evaluate(readBand);
    await page.evaluate(clearBand); await page.reload();
    if (!r || r.look !== 'profile' || !r.drawn || !r.full || r.opacity < 0.6 || r.fog) bad.push(`${name}: ${JSON.stringify(r)}`);
    else if (wide ? !r.cls.includes('mw-ban--art') : !r.cls.includes('mw-ban--cover') || r.head[0] < 0 || r.head[1] > r.height * 0.9) bad.push(`${name}: ${JSON.stringify(r)}`);
  }
  if (bad.length) throw new Error(bad.join('\n'));
  return out;
}

/** «المشهد» في رئيسية المانجا: كل عمل فيه صورة حادة تملأ البنر، غلافه أو بنره الرسمي. كان أسود لعمل تعذّر بنره وضبابًا لعمل بلا بنر. */
export async function pickScene() {
  const { patchAppearance } = await import('/v35/appearance.js');
  globalThis.sessionStorage.setItem('journey.band', JSON.stringify({ art: localStorage.getItem('vantara.art.v1'), look: localStorage.getItem('vantara.appearance.v1') }));
  patchAppearance((a) => ({ ...a, homes: { ...(a.homes ?? {}), manga: 'scene' } }));
}
export function readScene() {
  const box = document.querySelector('#hero .ms-art'), r = box?.getBoundingClientRect();
  if (!r) return null;
  const drawn = [...box.querySelectorAll('.ms-pic img')].filter((n) => { const b = n.getBoundingClientRect(); return n.complete && n.naturalWidth > 0 && b.width >= r.width - 2 && b.left <= r.left + 2 && b.right >= r.right - 2 && n.checkVisibility({ opacityProperty: true }); });
  return { drawn: drawn.length, fog: [...box.querySelectorAll('img')].filter((n) => /blur/.test(getComputedStyle(n).filter)).length, shade: Math.max(0, ...[...box.querySelectorAll('.ms-shade')].map((n) => Number(getComputedStyle(n).opacity))) };
}
export async function sceneBand({ home }) {
  let page = await home();
  await page.evaluate(pickScene); await page.reload(); page = await home();
  await page.waitForFunction(() => document.querySelector('#hero .ms-art'), null, { timeout: 20_000 });
  await wait(3000);
  const r = await page.evaluate(readScene);
  await page.evaluate(clearBand); await page.reload();
  if (!r?.drawn || r.fog || r.shade > 0.5) throw new Error(`«المشهد» بلا صورة حادة: ${JSON.stringify(r)}`);
  return r;
}
