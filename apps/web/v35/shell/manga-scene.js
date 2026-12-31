/**
 * «المشهد»: بنر رئيسية المانجا الثاني (المالك، 31 ديسمبر 2026: «بنر ثانٍ وباحترافية للمانجا»). بنر العمل الرسمي بعرض الشاشة، والغلاف
 * أمامه حادًا بحجمه الصادق، والاسم وزره بجانبه. القلب بمحرّك البنرات المشترك (createWorkFlow)، فهو كبنري الأنمي والسينما في اليد.
 *
 * ولا عمل بضباب (المالك): بنره الرسمي، ثم بنر أنميه أو أجزائه، ثم جدار من أغلفة مجلداته الحقيقية، ثم غلافه الوحيد كبيرًا. يُسأل عنه مرة
 * (مطابقة مؤكدة وحدها) ويُحفظ الجواب شهرًا.
 */
import { fetchMangaMatches, fetchMangaVolumes } from '../../lib/manga-meta.js';
import { officialArt } from '../../lib/official-art.js';
import { createWorkFlow } from '../flow.js';
import { heroDots } from '../home-look.js';
import { DUR, EASE, run } from '../motion-system.js';

const KEY = 'vantara.manga.scenes.v2', KEEP_MS = 30 * 86_400_000, MAX = 240;
const read = (storage) => { try { const v = JSON.parse(storage?.getItem(KEY) ?? '{}'); return v && typeof v === 'object' ? v : {}; } catch { return {}; } };
/**
 * أين تنظر العين في صورة عريضة، وكم تسطع: `{ x: 0..1 مركز أكثر مناطقها تفصيلًا، dim: كم تُعتّم }`. الجوال يرى ثلث الصورة، فالقص على
 * الوسط كان يُبقي ظهر البطل ويقص وجهه (Attack on Titan). والصورة الفاتحة تأكل الاسم والغلاف فتُعتّم بقدر سطوعها هي.
 * @param {Uint8ClampedArray} px @param {number} w @param {number} h @param {number} view عرض النافذة من عرض الصورة 0..1
 */
export function aimOf(px, w, h, view) {
  const lum = new Float32Array(w * h), col = new Float32Array(w);
  let sum = 0;
  for (let i = 0; i < w * h; i++) { lum[i] = (0.2126 * px[i * 4] + 0.7152 * px[i * 4 + 1] + 0.0722 * px[i * 4 + 2]) / 255; sum += lum[i]; }
  // الوجوه في النصف الأعلى غالبًا، والتفصيل فيها أعلى مما حولها
  for (let y = 1; y < h; y++) for (let x = 1; x < w; x++) { const i = y * w + x; col[x] += (Math.abs(lum[i] - lum[i - 1]) + Math.abs(lum[i] - lum[i - w])) * (y < h * 0.6 ? 1.4 : 1); }
  const span = Math.max(1, Math.min(w, Math.round(w * view)));
  let run = 0, best = -1, at = 0;
  for (let x = 0; x < w; x++) {
    run += col[x];
    if (x >= span) run -= col[x - span];
    // ميل خفيف للوسط: مناطق متقاربة لا ترمي الصورة إلى طرفها
    if (x >= span - 1) { const mid = (x - span / 2 + 0.5) / w, score = run * (1 - 0.25 * Math.abs(mid - 0.5)); if (score > best) { best = score; at = x - span + 1; } }
  }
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

/** مشاهد أعمال وأنواعها بأسمائها: `Map(اسم → { src, wall: أغلفة مجلداته, genres })`. ما عُرف لا يُسأل عنه ثانية. */
export async function scenesFor(titles, { storage = globalThis.localStorage, now = Date.now(), ask = fetchMangaMatches, volumes = fetchMangaVolumes } = {}) {
  const kept = read(storage), known = (t) => kept[t] && now - kept[t].at < KEEP_MS, lacks = [...new Set(titles)].filter((t) => t && !known(t));
  if (lacks.length) {
    try {
      const got = await ask(lacks);
      await Promise.all(lacks.map(async (t) => {
        const { art, genres } = got.get(t) ?? {}, src = officialArt(art?.banner) ?? null, wall = src ? [] : await volumes(t, { officialId: art?.id ?? null }).catch(() => []);
        kept[t] = { at: now, src, genres: (genres ?? []).slice(0, 3), ...(wall.length > 1 && { wall }) };
      }));
      const slim = Object.fromEntries(Object.entries(kept).sort(([, a], [, b]) => b.at - a.at).slice(0, MAX));
      try { storage?.setItem(KEY, JSON.stringify(slim)); } catch { /* يُسأل في الفتح القادم */ }
    } catch { /* بلا شبكة: ضوء الغلاف يكفي، ويُسأل لاحقًا */ }
  }
  return new Map(titles.map((t) => [t, { src: kept[t]?.src ?? null, wall: kept[t]?.wall ?? [], genres: kept[t]?.genres ?? [] }]));
}

/** @param {{ el: Function, hero: HTMLElement, titleOf: Function, mountImage: Function, openWork: Function, factsOf: (w: object) => string, linesOf: (w: object) => { acts: HTMLElement }, onAim: (i: number) => void }} ctx */
export function createMangaScene({ el, hero, titleOf, mountImage, openWork, factsOf, linesOf, onAim }) {
  let box = null, token = 0;
  function show(items, index = 0) {
    const mine = ++token;
    box?.remove();
    box = el('div', 'ms');
    const pictures = el('div', 'ms-art'), lift = el('div', 'ms-lift'), lines = el('div', 'flow-lines'), dots = heroDots(el, items.length);
    lift.append(lines, dots.node);
    box.append(pictures, lift);
    hero.append(box);
    const wides = new Map(items.map((w) => [w, officialArt(w.wideBanner)])), walls = new Map(), layers = new Map(), facts = new Map();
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
    /** جدار من أغلفة مجلداته، كجدار شاشة الدخول: كل صورة بحدّتها، بلا تكبير. */
    const wallOf = (covers) => {
      const n = pictures.clientWidth >= 700 ? 8 : 4, wall = el('div', 'ms-wall'), shade = el('i', 'ms-shade'), list = Array.from({ length: n * 2 }, (_, k) => covers[(k + (k >= n ? Math.ceil(covers.length / 2) : 0)) % covers.length]);
      wall.style.setProperty('--n', String(n));
      const imgs = list.map((src) => Object.assign(new Image(), { src, alt: '', decoding: 'async', draggable: false, referrerPolicy: 'no-referrer' }));
      wall.append(...imgs);
      shade.style.opacity = '0.34';
      return { nodes: [wall, shade], ready: Promise.all(imgs.map((x) => (x.decode?.() ?? Promise.resolve()).catch(() => x.remove()))) };
    };
    const build = (i) => {
      const w = items[i], art = el('div', 'ms-pic'), src = wides.get(w);
      let shown = null;
      if (src || walls.has(w)) { const p = src ? picture(src) : wallOf(walls.get(w)); art.append(...p.nodes); shown = p.ready.catch(() => {}); } else { const amb = el('div', 'ms-amb'); art.append(amb); shown = mountImage(amb, w); }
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
    // بنر وصل متأخرًا يحل محل ضوء الغلاف في طبقته نفسها، بتلاشٍ واحد
    const lacks = items.filter((w) => !wides.get(w) || !w.genres?.length);
    if (lacks.length) void scenesFor(lacks.map(titleOf)).then((found) => {
      if (mine !== token) return;
      for (const w of lacks) {
        const { src, wall = [], genres } = found.get(titleOf(w)) ?? {}, about = facts.get(w);
        if (!w.genres?.length && genres?.length) { w.genres = genres; if (about) { about.textContent = factsOf(w); run(about, [{ opacity: 0 }, { opacity: 1 }], { duration: DUR.small, easing: EASE.move, fill: 'none' }); } }
        if (wides.get(w) || (!src && wall.length < 2)) continue;
        if (src) wides.set(w, src); else walls.set(w, wall);
        const art = layers.get(w);
        if (!art) continue;
        const p = src ? picture(src) : wallOf(wall);
        void p.ready.then(() => {
          if (mine !== token) return;
          const old = [...art.children];
          art.append(...p.nodes);
          run(p.nodes[0], [{ opacity: 0 }, { opacity: 1 }], { duration: DUR.enter, easing: EASE.move, fill: 'none', onDone: () => { for (const n of old) n.remove(); } });
        }, () => {});
      }
    });
  }
  return { show, hide() { token += 1; box?.remove(); box = null; }, get on() { return Boolean(box); } };
}
