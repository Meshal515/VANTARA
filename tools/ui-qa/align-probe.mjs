/**
 * فاحص المحاذاة: يقيس كل نص ظاهر كما رُسم (مستطيلات حروفه لا صناديق CSS)، ويقول ما تراه العين غلطًا:
 *   نقاط برا «…» اسم إنجليزي مقصوص تُرسم خارج حافته
 *   برا      حرف يخرج عن بطاقته أو عن حافة الشاشة
 *   متداخل   نصّان من بطاقتين فوق بعض
 *   مشطور    سطر أخير مقطوع من نصفه
 *   مسنن     أسطر نص واحد محاذاة يمينًا لا تنتهي عند الحافة نفسها
 *   ملتصق   بطاقتان فوق بعض بلا مسافة بينهما
 *   متفاوت   السطر الثاني في بطاقات صف واحد على ارتفاعات مختلفة
 * تعمل داخل الصفحة. ترجع قائمة فارغة لصفحة سليمة.
 */
export function alignProbe({ root = '.page.active', max = 60 } = {}) {
  const host = document.querySelector(root);
  if (!host) return [{ kind: 'لا صفحة', what: root }];
  const W = innerWidth, out = [], leaves = [];
  const name = (n) => `${n.localName}.${String(n.className?.baseVal ?? n.className).trim().split(/\s+/).slice(0, 2).join('.')}`;
  const seen = (n) => n.checkVisibility?.({ contentVisibilityAuto: true, opacityProperty: true, visibilityProperty: true }) ?? true;
  const pinned = (n) => { for (let a = n; a && a !== host.parentElement; a = a.parentElement) if (/fixed|sticky/.test(getComputedStyle(a).position)) return true; return false; };
  const cardOf = (n) => n.closest('button, a, li, [role="button"], .an-hc, .mg-card, .uv-card');
  const walk = document.createTreeWalker(host, NodeFilter.SHOW_TEXT, { acceptNode: (t) => (t.nodeValue.trim() ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_SKIP) });
  while (walk.nextNode()) {
    const t = walk.currentNode, el = t.parentElement;
    if (!el || el.closest('style, script, [hidden], [aria-hidden="true"], .sr-only, .skeleton') || !seen(el)) continue;
    const range = document.createRange(); range.selectNodeContents(t);
    const cs = getComputedStyle(el), rects = [...range.getClientRects()].filter((r) => r.width > 1 && r.height > 4);
    if (!rects.length || Number(cs.opacity) < 0.1) continue;
    // ما يقصّه أبٌ له overflow لا يُرى: يُحسب المرئي وحده
    let clip = { l: -1e6, r: 1e6, t: -1e6, b: 1e6 }, box = null;
    for (let a = el; a && a !== document.body; a = a.parentElement) {
      const s = getComputedStyle(a);
      if (s.overflowX !== 'visible' || s.overflowY !== 'visible') { const r = a.getBoundingClientRect(); clip = { l: Math.max(clip.l, r.left), r: Math.min(clip.r, r.right), t: Math.max(clip.t, r.top), b: Math.min(clip.b, r.bottom) }; box ??= a; }
    }
    const vis = rects.map((r) => ({ l: Math.max(r.left, clip.l), r: Math.min(r.right, clip.r), t: Math.max(r.top, clip.t), b: Math.min(r.bottom, clip.b), full: r })).filter((r) => r.r - r.l > 1 && r.b - r.t > 1 && r.r > 0 && r.l < W);
    if (!vis.length) continue;
    leaves.push({ t, el, cs, vis, card: cardOf(el), box, pinned: pinned(el) });
  }
  const say = (kind, leaf, px, more = '') => { if (out.length < max) out.push({ kind, what: name(leaf.el), px: Math.round(px), text: leaf.t.nodeValue.trim().slice(0, 34), more }); };
  for (const f of leaves) {
    const b = f.card?.getBoundingClientRect();
    if (b) {
      const over = Math.max(...f.vis.map((r) => Math.max(b.left - r.l, r.r - b.right)));
      if (over > 1.5) say('برا', f, over, name(f.card));
    }
    // سطر مقطوع من نصفه: يُرى منه أقل من ثلاثة أرباعه، وليس شريطًا يُمرَّر
    if (f.box && !/auto|scroll/.test(getComputedStyle(f.box).overflowY)) {
      const last = f.vis.at(-1), h = last.full.height, shown = last.b - last.t;
      if (shown > 2 && shown < h * 0.72 && last.b < last.full.bottom - 2) say('مشطور', f, h - shown, name(f.box));
    }
    // قص لاتيني محاذى يمينًا: المتصفح يرسم نقاطه بعد الحافة ولا يحسبها في مستطيلات النص (clip-text.js يمنعه)
    if (f.cs.webkitLineClamp !== 'none' && f.el.scrollHeight > f.el.clientHeight + 2 && /^[^\p{Script=Arabic}]*?\p{Script=Latin}/u.test(f.el.textContent) && /right|start/.test(f.cs.textAlign) && !(f.cs.textAlign === 'start' && f.cs.direction === 'ltr' && f.cs.unicodeBidi !== 'plaintext')) say('نقاط برا', f, 10);
    if (f.vis.length > 1 && /right|end|start/.test(f.cs.textAlign) && f.cs.textAlign !== 'left') {
      const lines = new Map(); for (const r of f.vis) { const k = Math.round(r.full.top); lines.set(k, Math.max(lines.get(k) ?? -1e6, r.r)); }
      const ends = [...lines.values()], gap = Math.max(...ends) - Math.min(...ends);
      if (f.cs.direction === 'rtl' || f.cs.textAlign === 'right') if (gap > 3 && ends.length > 1) say('مسنن', f, gap);
    }
  }
  for (let i = 0; i < leaves.length; i++) for (let j = i + 1; j < leaves.length; j++) {
    const a = leaves[i], b = leaves[j];
    if ((a.card === b.card && a.card) || a.pinned !== b.pinned) continue;
    if (a.el.contains(b.el) || b.el.contains(a.el)) continue;
    for (const x of a.vis) for (const y of b.vis) {
      const w = Math.min(x.r, y.r) - Math.max(x.l, y.l), h = Math.min(x.b, y.b) - Math.max(x.t, y.t);
      if (w > 1.5 && h > 5) { say('متداخل', a, w, `مع «${b.t.nodeValue.trim().slice(0, 24)}»`); break; }
    }
  }
  // بطاقات متجاورة أعلاها واحد: السطر الذي تحت الاسم على ارتفاع واحد
  const rows = new Map();
  for (const f of leaves) if (f.card?.parentElement && !f.card.matches('.dw-door, .shortcut')) { const r = f.card.getBoundingClientRect(); const k = f.card.parentElement; if (!rows.has(k)) rows.set(k, []); rows.get(k).push({ f, top: Math.round(r.top), y: f.vis[0].full.top - r.top }); }
  for (const list of rows.values()) {
    const by = new Map();
    for (const x of list) { const k = `${x.top}|${x.f.el.localName}.${String(x.f.el.className).split(' ')[0]}|${x.f.el.parentElement?.className ?? ''}`; if (!by.has(k)) by.set(k, []); by.get(k).push(x); }
    for (const g of by.values()) { const cards = new Set(g.map((x) => x.f.card)); if (cards.size < 2) continue; const ys = g.map((x) => x.y), d = Math.max(...ys) - Math.min(...ys); if (d > 3) say('متفاوت', g[0].f, d, `${cards.size} بطاقات`); }
  }
  // بطاقتان فوق بعض بلا مسافة: معلومات الأولى على غلاف الثانية
  const byParent = new Map();
  for (const f of leaves) if (f.card?.parentElement) { const r = f.card.getBoundingClientRect(), k = f.card.parentElement; if (!byParent.has(k)) byParent.set(k, new Map()); byParent.get(k).set(f.card, { f, r }); }
  for (const cards of byParent.values()) {
    const list = [...cards.values()];
    for (const { f, r } of list) { const below = list.map((x) => x.r).filter((x) => Math.abs(x.left - r.left) < 3 && x.top > r.top + 20).sort((x, y) => x.top - y.top)[0]; if (below && below.top - r.bottom < 6 && r.height > 90) { say('ملتصق', f, 6 - (below.top - r.bottom)); break; } }
  }
  return out;
}

/** أسوأ النصوص الحقيقية: أسماء طويلة جدًا بجانب قصيرة، في كل بطاقة ظاهرة. يكشف ما لا تكشفه بيانات الاختبار القصيرة. */
export function longNames({ root = '.page.active' } = {}) {
  const names = ['The Terminally Ill Miss Goes Undercover In The Dark Family Mansion', 'Fallborn', 'The villainess sister hides her wealth', 'That Time I Got Reincarnated as a Slime: Trinity in Tempest', 'Solo Leveling'];
  let i = 0;
  for (const n of document.querySelectorAll(`${root} :is(.dw-t, .card-title, .cn-poster-title, .an-card-title, .an-poster-title, .uv-t, .up-title, .an-hc-title, .cn-hc-title)`)) { const t = [...n.childNodes].find((c) => c.nodeType === 3 && c.nodeValue.trim()); if (t) t.replaceWith(document.createTextNode(names[i++ % names.length])); }
  return i;
}
