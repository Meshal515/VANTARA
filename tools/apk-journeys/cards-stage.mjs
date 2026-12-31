/**
 * مسرح البطاقات (30 ديسمبر 2026): وحدات التطبيق وأساليبه نفسها ببيانات ثابتة بلا شبكة. تستعمله رحلة المحاكي، ويصلح في أي
 * متصفح. كل دالة تُرسل للصفحة كما هي: لا تعتمد على شيء خارجها.
 */

/** ست بطاقات. `tablet`: الوحدة نفسها كأن الشاشة شاشة آيباد (المحاكي جوال)، فيُختبر لمس النظام الحقيقي على نافذتها. */
export async function mountCards({ tablet }) {
  const { cardWork, installCardLife } = await import('/v35/card-life.js');
  const { glyph } = await import('/v35/icons.js');
  const art = (h, w = 200, t = 300) => 'data:image/svg+xml,' + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${t}"><rect width="${w}" height="${t}" fill="hsl(${h} 60% 45%)"/></svg>`);
  const el = (t, c, v) => { const n = document.createElement(t); if (c) n.className = c; if (v != null) n.textContent = v; return n; };
  document.getElementById('cardsStage')?.remove();
  const stage = el('div', 'v35');
  stage.id = 'cardsStage';
  stage.style.cssText = 'position:fixed;inset:0;z-index:2147483000;overflow:hidden;background:#000;padding:140px 16px;display:grid;grid-template-columns:repeat(3,1fr);gap:14px;align-content:start';
  const seen = (window.__cards = { opened: 0, played: 0, life: null });
  for (let i = 0; i < 6; i += 1) {
    const c = el('button', 'an-card'), frame = el('span', 'an-poster'), img = el('img');
    c.style.width = 'auto';
    img.src = art(i * 55);
    frame.append(img);
    c.append(frame, el('span', 'an-card-title', `عمل ${i + 1}`));
    c.onclick = () => { seen.opened += 1; };
    stage.append(cardWork(c, { ref: `anime:${i + 1}`, work: {} }));
  }
  document.body.append(stage);
  const win = !tablet ? window : new Proxy(window, { get: (t, k) => (k === 'matchMedia' ? () => ({ matches: true }) : typeof t[k] === 'function' ? t[k].bind(t) : t[k]) });
  const scene = art(210, 960, 540);
  seen.life = installCardLife(stage, { win, el, glyph, bounds: () => stage.getBoundingClientRect(), describe: (card) => ({
    ref: 'x', kind: 'anime', title: card.textContent, facts: { score: 8.4, form: 'مسلسل', year: 2026 }, where: { label: 'الحلقة 4 · بقي 18 دقيقة', ratio: 0.3 }, saved: false, toggle: () => true,
    primary: { icon: 'play', label: 'أكمل الحلقة 4', run: () => { seen.played += 1; } }, open: () => card.click(), more: async () => ({ scene: { src: scene, a: 16 / 9, x: 0.5, y: 0.3 }, logo: null }),
  }) });
  await new Promise((r) => setTimeout(r, 600));
  const r = stage.children[4].firstElementChild.getBoundingClientRect();
  return { x: r.left + r.width / 2, y: r.top + r.height / 2, dpr: devicePixelRatio, outside: { x: innerWidth / 2, y: 40 } };
}

/** ما على الشاشة الآن: النافذة داخلها وتغطي غلافها، وزرها مرسوم وفي متناول الإصبع (لا شيء فوقه). */
export function readCards() {
  const s = window.__cards, air = document.querySelector('#cardsStage .cl-air'), go = air?.querySelector('.cl-go');
  const out = { opened: s.opened, played: s.played, air: document.querySelectorAll('#cardsStage .cl-air').length, live: document.querySelectorAll('#cardsStage .cl-on').length };
  if (!air) return out;
  const box = air.querySelector('.cl-win').getBoundingClientRect(), art = document.querySelector('#cardsStage').children[4].firstElementChild.getBoundingClientRect(), b = go.getBoundingClientRect();
  const hit = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2), img = [...air.querySelectorAll('.cl-win img')].at(-1);
  return { ...out, inside: box.left >= 0 && box.top >= 0 && box.right <= innerWidth + 1 && box.bottom <= innerHeight + 1, covers: box.left <= art.left + 2 && box.right >= art.right - 2 && box.top <= art.top + 2 && box.bottom >= art.bottom - 2, scene: Boolean(img?.naturalWidth) && box.width > art.width * 1.4, reach: Boolean(hit?.closest('.cl-go')), ink: Number(getComputedStyle(go.parentElement).opacity), go: { x: b.left + b.width / 2, y: b.top + b.height / 2 } };
}
export function closeCards() { window.__cards?.life?.destroy(); document.getElementById('cardsStage')?.remove(); delete window.__cards; }
