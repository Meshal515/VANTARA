/**
 * «المشهد»: بنر رئيسية المانجا الثاني (المالك، 31 ديسمبر 2026: «بنر ثانٍ وباحترافية للمانجا»). بنر العمل الرسمي بعرض الشاشة، والغلاف
 * أمامه حادًا بحجمه الصادق، والاسم وزره بجانبه. القلب بمحرّك البنرات المشترك (createWorkFlow)، فهو كبنري الأنمي والسينما في اليد.
 *
 * ولا عمل بضباب (المالك): بنره الرسمي، ثم بنر أنميه أو أجزائه، ثم غلافه نفسه بنرًا بمقطع محسوب (كان جدارًا من أغلفة مجلداته، أو ضبابًا). يُسأل عنه مرة
 * (مطابقة مؤكدة وحدها) ويُحفظ الجواب شهرًا.
 */
import { fetchMangaMatches } from '../../lib/manga-meta.js';
import { officialArt } from '../../lib/official-art.js';
import { bandFor, skin } from '../../lib/cover-band.js';
import { createWorkFlow } from '../flow.js';
import { heroDots } from '../home-look.js';
import { DUR, EASE, run } from '../motion-system.js';

/** نصيب الوجوه مقابل نصيب التفصيل. قيس بالعين على أربعة عشر بنرًا رسميًا. */
const FACE = 0.7;
const KEY = 'vantara.manga.scenes.v2', KEEP_MS = 30 * 86_400_000, MAX = 240;
const read = (storage) => { try { const v = JSON.parse(storage?.getItem(KEY) ?? '{}'); return v && typeof v === 'object' ? v : {}; } catch { return {}; } };
/**
 * أين تنظر العين في صورة عريضة، وكم تسطع: `{ x: 0..1 أين تبدأ النافذة، dim: كم تُعتّم }`. الجوال يرى ثلث الصورة، فالقص على الوسط كان
 * يُبقي ظهر البطل ويقص وجهه (Attack on Titan). والتفصيل وحده لا يعرف الوجه: شريط Jujutsu Kaisen الرسمي اختير منه وسط بلا رؤوس وباندا
 * مائل، ووجوه أبطاله الثلاثة على طرفيه (صورة المالك، 31 ديسمبر 2026)؛ فبشرة الوجه في النصف الأعلى أثقل من التفصيل. والصورة الفاتحة تأكل الاسم والغلاف فتُعتّم بقدر سطوعها هي.
 * @param {Uint8ClampedArray} px @param {number} w @param {number} h @param {number} view عرض النافذة من عرض الصورة 0..1
 */
export function aimOf(px, w, h, view) {
  const lum = new Float32Array(w * h), col = new Float32Array(w), face = new Float32Array(w);
  let sum = 0;
  for (let i = 0; i < w * h; i++) { lum[i] = (0.2126 * px[i * 4] + 0.7152 * px[i * 4 + 1] + 0.0722 * px[i * 4 + 2]) / 255; sum += lum[i]; }
  // الوجوه في النصف الأعلى غالبًا، والتفصيل فيها أعلى مما حولها
  for (let y = 1; y < h; y++) for (let x = 1; x < w; x++) { const i = y * w + x; col[x] += (Math.abs(lum[i] - lum[i - 1]) + Math.abs(lum[i] - lum[i - w])) * (y < h * 0.6 ? 1.4 : 1); }
  // وجه: بشرة بجوارها شعر أو ظل داكن. مساحة فاتحة وحدها ثوب أو سماء أو فراء
  for (let y = Math.floor(h * 0.08); y < h * 0.8; y++) for (let x = 2; x < w - 2; x++) {
    const i = (y * w + x) * 4;
    if (skin(px[i] / 255, px[i + 1] / 255, px[i + 2] / 255, lum[y * w + x]) && Math.min(lum[y * w + x - 2], lum[y * w + x + 2], lum[Math.max(0, y - 2) * w + x]) < lum[y * w + x] - 0.28) face[x] += y < h * 0.65 ? 1 : 0.5;
  }
  const span = Math.max(1, Math.min(w, Math.round(w * view)));
  /** مجموع كل نافذة، ونصيبها من أكبرها. */
  const share = (a) => { const s = []; let run = 0; for (let x = 0; x < w; x++) { run += a[x]; if (x >= span) run -= a[x - span]; if (x >= span - 1) s.push(run); } const top = Math.max(...s, 1e-6); return { top, of: s.map((v) => v / top) }; };
  const detail = share(col), faces = share(face), sure = faces.top > span * h * 0.012;
  let best = -1, at = 0;
  // ميل خفيف للوسط: مناطق متقاربة لا ترمي الصورة إلى طرفها
  for (let x = 0; x < detail.of.length; x++) { const mid = (x + span / 2) / w, score = (detail.of[x] + (sure ? faces.of[x] * FACE : 0)) * (1 - 0.25 * Math.abs(mid - 0.5)); if (score > best) { best = score; at = x; } }
  return { x: w === span ? 0.5 : at / (w - span), dim: Math.max(0, Math.min(0.42, (sum / (w * h) - 0.34) * 0.8)) };
}
const aims = new Map();
/** يوجّه الصورة ويعتّمها بعد أن تُفك، قبل أن تُرى. مصدر لا يسمح بقراءة بكسلاته: الوسط كما كان. */
function aim(img, shade, view) {
  try {
    let a = aims.get(img.src);
    if (!a) {
      const c = document.createElement('canvas'), g = c.getContext('2d', { willReadFrequently: true });
      c.width = 96; c.height = Math.max(8, Math.round((96 * img.naturalHeight) / img.naturalWidth));
      g.drawImage(img, 0, 0, c.width, c.height);
      a = aimOf(g.getImageData(0, 0, c.width, c.height).data, c.width, c.height, view);
      aims.set(img.src, a);
    }
    img.style.objectPosition = `${(a.x * 100).toFixed(1)}% 22%`;
    shade.style.opacity = a.dim.toFixed(3);
  } catch { /* الوسط */ }
}

/** مشاهد أعمال وأنواعها بأسمائها: `Map(اسم → { src, genres })`. ما عُرف لا يُسأل عنه ثانية. */
export async function scenesFor(titles, { storage = globalThis.localStorage, now = Date.now(), ask = fetchMangaMatches } = {}) {
  const kept = read(storage), known = (t) => kept[t] && now - kept[t].at < KEEP_MS, lacks = [...new Set(titles)].filter((t) => t && !known(t));
  if (lacks.length) {
    try {
      const got = await ask(lacks);
      for (const t of lacks) { const { art, genres } = got.get(t) ?? {}; kept[t] = { at: now, src: officialArt(art?.banner) ?? null, genres: (genres ?? []).slice(0, 3) }; }
      const slim = Object.fromEntries(Object.entries(kept).sort(([, a], [, b]) => b.at - a.at).slice(0, MAX));
      try { storage?.setItem(KEY, JSON.stringify(slim)); } catch { /* يُسأل في الفتح القادم */ }
    } catch { /* بلا شبكة: الغلاف يكفي، ويُسأل لاحقًا */ }
  }
  return new Map(titles.map((t) => [t, { src: kept[t]?.src ?? null, genres: kept[t]?.genres ?? [] }]));
}

/** @param {{ el: Function, hero: HTMLElement, titleOf: Function, mountImage: Function, openWork: Function, factsOf: (w: object) => string, linesOf: (w: object) => { acts: HTMLElement }, onAim: (i: number) => void, knownWide?: (w: object) => string | null, findWide?: (w: object) => Promise<string | null> }} ctx `knownWide`: البنر المحفوظ لهذا العمل، و`findWide`: يُسأل عنه ويُحفظ */
export function createMangaScene({ el, hero, titleOf, mountImage, openWork, factsOf, linesOf, onAim, knownWide = () => null, findWide = async () => null }) {
  let box = null, token = 0;
  function show(items, index = 0) {
    const mine = ++token;
    box?.remove();
    box = el('div', 'ms');
    const pictures = el('div', 'ms-art'), lift = el('div', 'ms-lift'), lines = el('div', 'flow-lines'), dots = heroDots(el, items.length);
    lift.append(lines, dots.node);
    box.append(pictures, lift);
    hero.append(box);
    const wides = new Map(items.map((w) => [w, officialArt(w.wideBanner) ?? knownWide(w)])), layers = new Map(), facts = new Map();
    /** صورة عريضة موجَّهة ومعتَّمة بقدرها، ووعد برسمها. */
    const picture = (src) => {
      const img = Object.assign(new Image(), { alt: '', decoding: 'async', draggable: false, className: 'ms-wide', referrerPolicy: 'no-referrer', crossOrigin: 'anonymous' }), shade = el('i', 'ms-shade');
      const view = () => { const at = pictures.clientWidth / Math.max(1, pictures.clientHeight), own = img.naturalWidth / Math.max(1, img.naturalHeight); return Math.min(1, at / own); };
      const ready = new Promise((done, fail) => {
        img.onload = () => { if (img.crossOrigin) aim(img, shade, view()); done(); };
        img.onerror = () => { if (!img.crossOrigin) return fail(new Error('scene')); img.removeAttribute('crossorigin'); img.src = src; };
      });
      img.src = src;
      return { nodes: [img, shade], ready };
    };
    /**
     * غلافه نفسه بنرًا: حادًا وبعرضه كله، ومقطعه محسوب (lib/cover-band.js) كصفحة العمل. تحت كل مشهد: عمل بلا بنر رسمي هذا بنره، وبنر تعذّر
     * تحميله لا يترك سوادًا (Seijo no Maryoku في صورة المالك، 31 ديسمبر 2026).
     */
    const bandOf = (w) => {
      const base = el('div', 'ms-band'), shade = el('i', 'ms-shade');
      const ready = Promise.resolve(mountImage(base, w)).then(async () => {
        const img = base.querySelector(':scope > img');
        if (!img) return;
        await img.decode?.().catch(() => {});
        const { y, dim } = bandFor(img, pictures.clientWidth / Math.max(1, pictures.clientHeight));
        base.style.setProperty('--band-y', `${(y * 100).toFixed(1)}%`);
        shade.style.opacity = dim.toFixed(3);
      }).catch(() => {});
      return { nodes: [base, shade], ready };
    };
    /** البنر الرسمي فوق الغلاف حين يُفك، بتلاشٍ واحد. وما تحته يُزال بعده: طبقة واحدة تتحرك مع السحبة. */
    const raise = (art, src, soft) => {
      const p = picture(src), old = [...art.children];
      return p.ready.then(() => {
        if (mine !== token) return;
        art.append(...p.nodes);
        const clear = () => { for (const n of old) n.remove(); };
        if (soft && art.isConnected) run(p.nodes[0], [{ opacity: 0 }, { opacity: 1 }], { duration: DUR.enter, easing: EASE.move, fill: 'none', onDone: clear }); else clear();
      });
    };
    const build = (i) => {
      const w = items[i], art = el('div', 'ms-pic'), src = wides.get(w);
      let shown = null;
      const base = bandOf(w);
      art.append(...base.nodes);
      // ما يُنتظر قبل أن يدخل: بنره إن عُرف، وإلا أو إن تعذّر فغلافه
      shown = src ? raise(art, src, false).catch(() => base.ready) : base.ready;
      layers.set(w, art);
      const root = el('div', 'ms-body'), cover = el('button', 'ms-cover'), text = el('div', 'ms-text'), name = el('h3', 'ms-name', titleOf(w)), about = el('p', 'ms-facts', factsOf(w) || '\u00a0'), { acts } = linesOf(w);
      name.dir = 'auto';
      cover.type = 'button';
      cover.setAttribute('aria-label', titleOf(w));
      cover.onclick = () => void openWork(w);
      void mountImage(cover, w);
      facts.set(w, about);
      if (w._heroNote) text.append(el('p', 'ms-kicker', w._heroNote));
      text.append(name, about);
      root.append(cover, text, acts);
      return { art, root, copy: [cover, text], steady: [acts], shown };
    };
    // الكمبيوتر: بقية أعمال البنر أغلفة صغيرة في طرفه، والضغط ينتقل إليها. كتشكيلة بنر الأنمي
    const lineup = el('div', 'ms-lineup');
    lineup.setAttribute('role', 'group');
    lineup.setAttribute('aria-label', 'أعمال البنر');
    const mark = (at) => { [...lineup.children].forEach((n, k) => { n.classList.toggle('is-on', k === at); n.setAttribute('aria-current', String(k === at)); }); };
    if (items.length > 1) {
      lineup.append(...items.map((w, i) => { const b = el('button', 'ms-pick'); b.type = 'button'; b.setAttribute('aria-label', titleOf(w)); void mountImage(b, w); b.onclick = () => { if (flow.at !== i) flow.go(i, Math.sign(i - flow.at) || 1, { duration: DUR.big }); }; return b; }));
      lift.append(lineup);
    }
    const flow = createWorkFlow({
      stage: box, pictures, lines, build, dots, onAim: (i) => { mark(i); onAim(i); },
      next: (i, side) => (items.length > 1 ? (i + side + items.length) % items.length : null),
    });
    flow.set(Math.min(index, items.length - 1));
    mark(flow.at);
    pictures.onclick = () => void openWork(items[flow.at]);
    // بنر وصل متأخرًا يحل محل الغلاف في طبقته نفسها، بتلاشٍ واحد
    const lacks = items.filter((w) => !wides.get(w) || !w.genres?.length);
    if (lacks.length) void scenesFor(lacks.map(titleOf)).then((found) => {
      if (mine !== token) return;
      for (const w of lacks) {
        const { src, genres } = found.get(titleOf(w)) ?? {}, about = facts.get(w);
        if (!w.genres?.length && genres?.length) { w.genres = genres; if (about) { about.textContent = factsOf(w); run(about, [{ opacity: 0 }, { opacity: 1 }], { duration: DUR.small, easing: EASE.move, fill: 'none' }); } }
        if (wides.get(w)) continue;
        // لم يُعرف باسمه المكتوب: يُسأل برقمه وبقية أسمائه، مرة كل أسبوعين (lib/manga-wide.js)
        void Promise.resolve(src ?? findWide(w)).then((url) => {
          if (!url || mine !== token) return;
          wides.set(w, url);
          const art = layers.get(w);
          return art && raise(art, url, true);
        }).catch(() => { /* الغلاف تحته يكفي */ });
      }
    });
  }
  return { show, hide() { token += 1; box?.remove(); box = null; }, get on() { return Boolean(box); } };
}
