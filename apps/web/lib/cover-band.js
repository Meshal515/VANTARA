/**
 * الغلاف العمودي بنرًا، حين لا بنر للعمل أصلًا (المالك، 31 ديسمبر 2026: «بدل ما تموّهها الغلاف نفسه يكون بانر بطريقة ذكية… بأعلى جودة
 * وبمنطقة احترافية»، و«مو زوم على الوجه، بيكون مضحك»).
 *
 * النافذة بعرض الغلاف كله دائمًا، فلا تكبير فوق ما تطلبه الشاشة. الذي يُختار أين تقع عموديًا وحده: الشخصيات برؤوسها ومساحتها،
 * بعيدًا عن الاسم المكتوب، ولا وجه يقطعه طرفها الأعلى، ولا نزول إلى الأرجل. قيس بالعين على 48 غلافًا (كوري وياباني وصيني).
 */
const W = 64;
/** لا تنزل النافذة عن هذا من المتاح: تحته أرجل وأسماء، والرؤوس فوقه. */
const LOWEST = 0.5;
/** كم يُرى كل سطر من النافذة: أعلاها تحت أزرار الصفحة، وأسفلها يذوب في الأسود ويجلس عليه الاسم والغلاف. المهم يقع بينهما. */
const seen = (k) => (k < 0.1 ? 0.7 : k < 0.58 ? 1.25 : k < 0.86 ? 1.25 - ((k - 0.58) / 0.28) * 1.05 : 0.1);
/** حين لا تُقرأ بكسلات الصورة (مصدر لا يسمح): حيث تقع الرؤوس في أكثر الأغلفة. */
export const USUAL = Object.freeze({ y: 0.18, dim: 0 });

/** بشرة: وجوه وأيدٍ في كل أسلوب رسم. القنوات 0..1 و`l` سطوعها. والأبيض المائل للصفرة فراء أو ورق لا بشرة. */
export const skin = (r, g, b, l) => { const top = Math.max(r, g, b), sat = top ? (top - Math.min(r, g, b)) / top : 0; return r > g && g >= b * 0.92 && r > 0.5 && sat > (l > 0.9 ? 0.12 : 0.08) && sat < 0.62 && l > 0.42; };

/**
 * @param {Uint8ClampedArray} px RGBA @param {number} w @param {number} h
 * @param {number} view نسبة عرض البنر إلى ارتفاعه
 * @returns {{ y: number, dim: number }} `y`: أين تبدأ النافذة من المتاح لها 0..1 (object-position)، و`dim`: كم يُعتّم غلاف ساطع ليُقرأ ما فوقه
 */
export function bandOf(px, w, h, view) {
  const lum = new Float32Array(w * h), row = new Float32Array(h), text = new Float32Array(h);
  for (let i = 0; i < w * h; i += 1) lum[i] = (0.2126 * px[i * 4] + 0.7152 * px[i * 4 + 1] + 0.0722 * px[i * 4 + 2]) / 255;
  for (let y = 0; y < h; y += 1) {
    let warm = 0, detail = 0, strong = 0;
    const parts = new Set();
    for (let x = 0; x < w; x += 1) {
      const i = y * w + x, r = px[i * 4] / 255, g = px[i * 4 + 1] / 255, b = px[i * 4 + 2] / 255, l = lum[i];
      const edge = Math.abs(l - lum[x ? i - 1 : i]) + Math.abs(l - lum[y ? i - w : i]), mid = Math.exp(-(((x - w / 2) / (w * 0.42)) ** 2));
      if (skin(r, g, b, l)) warm += mid;
      detail += Math.min(edge, 0.35) * mid;
      if (edge > 0.38) { strong += 1; parts.add(Math.floor((x * 8) / w)); }
    }
    text[y] = (strong / w) * (parts.size / 8); // اسم مكتوب: حواف حادة على امتداد العرض، لا متجمعة كالرسم
    row[y] = (warm + detail * 0.9) / w - text[y] * 1.5;
  }
  const soft = row.map((_, y) => { let s = 0; for (let k = -2; k <= 2; k += 1) s += row[y + k] ?? 0; return s / 5; });
  const n = Math.max(4, Math.min(h, Math.round(w / view))), room = h - n, sum = (a, from, to) => { let s = 0; for (let k = Math.max(0, from); k < to; k += 1) s += a[k]; return s; };
  const weight = Array.from({ length: n }, (_, k) => seen(k / n));
  let best = -Infinity, at = 0;
  for (let y = 0; y <= Math.round(room * LOWEST); y += 1) {
    const above = Math.floor(n / 5), p = y / Math.max(1, room);
    let worth = 0;
    for (let k = 0; k < n; k += 1) worth += soft[y + k] * weight[k];
    const cut = y ? sum(soft, y - above, y) / Math.min(above, y) : 0; // ما فوق الطرف مباشرة: وجه مقطوع
    const v = worth / n - cut * 0.55 - (sum(text, y, y + n) / n) * 0.8 - 0.16 * Math.max(0, p - 0.3) - 0.05 * Math.max(0, 0.06 - p);
    if (v > best) { best = v; at = y; }
  }
  const light = sum(lum, at * w, (at + n) * w) / (n * w);
  return { y: at / Math.max(1, room), dim: Math.max(0, Math.min(0.34, (light - 0.4) * 0.7)) };
}

/** يقرأ صورة مفكوكة ويقول أين نافذتها. مصدر لا يسمح بقراءته: المعتاد. */
export function bandFor(img, view) {
  try {
    const h = Math.max(8, Math.round((W * img.naturalHeight) / img.naturalWidth)), c = document.createElement('canvas');
    c.width = W; c.height = h;
    const g = c.getContext('2d', { willReadFrequently: true });
    g.drawImage(img, 0, 0, W, h);
    return bandOf(g.getImageData(0, 0, W, h).data, W, h, view);
  } catch { return USUAL; }
}
