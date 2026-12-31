// يُشغَّل داخل WebView الحقيقي (page.evaluate): ما يصل إليه الإصبع فعلًا، لا ما هو موجود في الصفحة.

/** مركز عنصر، وهل هو ما تراه العين ويلمسه الإصبع هناك، وكم يُرى منه. */
export function reach(selector) {
  const n = [...document.querySelectorAll(selector)].find((x) => x.getBoundingClientRect().width > 0 && !x.closest('[inert]'));
  if (!n) return { found: false };
  const r = n.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2, touch = document.elementFromPoint(x, y);
  // طبقة لا تلتقط اللمس (جدار، ستار) تغطي ولا تُسأل: تُسأل هنا كغيرها، فالمقصود ما تراه العين
  const all = document.createElement('style');
  all.textContent = '* { pointer-events: auto !important }';
  document.head.append(all);
  const shown = (h) => { let o = 1; for (let p = h; p; p = p.parentElement) { const c = getComputedStyle(p); if (c.visibility === 'hidden') return false; o *= Number(c.opacity); } return o > 0.02; };
  const hit = document.elementsFromPoint(x, y).find(shown);
  all.remove();
  const own = (h) => Boolean(h && (h === n || n.contains(h)));
  let seen = 1;
  for (let p = n; p; p = p.parentElement) seen *= Number(getComputedStyle(p).opacity);
  return { found: true, text: n.textContent.trim().slice(0, 40), mine: own(touch) && own(hit), over: String(hit?.className?.baseVal ?? hit?.className ?? ''), seen, x, y, dpr: devicePixelRatio };
}

/** بنر متوسّع بثلاثة أعمال: يُقلب، ثم تُمسك القلبة بلمسة على الزر وتُرفع. من يُلمس، وهل خفت الزر لحظة؟ */
export async function flipThenTouch() {
  const { createExpandBanner } = await import('/v35/hero-expand.js');
  const el = (t, c, v) => { const n = document.createElement(t); if (c) n.className = c; if (v != null) n.textContent = v; return n; };
  const stage = el('div', ''), opened = [], wait = (ms) => new Promise((r) => setTimeout(r, ms));
  stage.id = 'flipStage';
  stage.style.cssText = 'position:fixed;inset:0;z-index:2147483000;background:#000;padding-top:80px';
  const cover = 'data:image/svg+xml,%3Csvg xmlns="http://www.w3.org/2000/svg" width="320" height="200"%3E%3Crect width="320" height="200" fill="%23346"/%3E%3C/svg%3E';
  const banner = createExpandBanner({ el, label: 'فحص', items: ['أ', 'ب', 'ج'].map((label) => ({
    label, load: async () => ({ src: cover }), open: () => {},
    info: () => { const acts = el('div', 'cn-bill-actions'), b = el('button', 'cn-btn cn-btn--play', `شاهد ${label}`); b.type = 'button'; b.onclick = () => opened.push(label); acts.append(b); return [el('p', '', label), acts]; },
  })) });
  stage.append(banner.node);
  document.querySelector('.v35').append(stage);
  await wait(500);
  banner.select(1, true);
  await wait(330);
  const b = [...stage.querySelectorAll('.cn-btn--play')].find((n) => n.textContent === 'شاهد ب'), r = b.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2;
  const hit = document.elementFromPoint(x, y), mine = hit === b, opacity = () => { let o = 1; for (let p = b; p && p !== stage; p = p.parentElement) o *= Number(getComputedStyle(p).opacity); return o; };
  const at = { pointerId: 7, pointerType: 'touch', isPrimary: true, bubbles: true, clientX: x, clientY: y }, before = opacity();
  (hit ?? stage).dispatchEvent(new PointerEvent('pointerdown', at));
  await wait(40);
  (hit ?? stage).dispatchEvent(new PointerEvent('pointerup', at));
  if (mine) hit.click();
  let least = before;
  for (const until = performance.now() + 900; performance.now() < until;) { await new Promise((q) => requestAnimationFrame(q)); least = Math.min(least, opacity()); }
  const out = { mine, before, least, opened, end: opacity() };
  stage.remove();
  return out;
}
