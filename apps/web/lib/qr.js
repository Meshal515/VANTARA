/**
 * رمز QR لنص (رابط الخادم أو دعوته) على الجهاز نفسه، بلا مكتبة ولا خدمة تعرف الرابط. ترميز البايتات، وتصحيح M (يُقرأ وربع
 * منه مغطى تقريبًا)، من الإصدار 1 إلى 10: 213 بايت، وأطول رابط دعوة دون ذلك بكثير. ISO/IEC 18004.
 */

/** [كلمات البيانات والتصحيح كلها، تصحيح كل كتلة، عدد الكتل] لمستوى M. */
const VERSIONS = [null, [26, 10, 1], [44, 16, 1], [70, 26, 1], [100, 18, 2], [134, 24, 2], [172, 16, 4], [196, 18, 4], [242, 22, 4], [292, 22, 5], [346, 26, 5]];
const ALIGN = [null, [], [6, 18], [6, 22], [6, 26], [6, 30], [6, 34], [6, 22, 38], [6, 24, 42], [6, 26, 46], [6, 28, 50]];

const EXP = new Uint8Array(512);
const LOG = new Uint8Array(256);
for (let i = 0, x = 1; i < 255; i += 1) { EXP[i] = EXP[i + 255] = x; LOG[x] = i; x = (x << 1) ^ (x & 128 ? 0x11d : 0); }
const mul = (a, b) => (a && b ? EXP[LOG[a] + LOG[b]] : 0);

function correction(data, degree) {
  let gen = [1];
  for (let i = 0; i < degree; i += 1) gen = [...gen, 0].map((v, k) => v ^ (k ? mul(gen[k - 1], EXP[i]) : 0));
  const rest = [...data, ...new Array(degree).fill(0)];
  for (let i = 0; i < data.length; i += 1) { const lead = rest[i]; if (lead) for (let k = 0; k <= degree; k += 1) rest[i + k] ^= mul(gen[k], lead); }
  return rest.slice(data.length);
}

function codewords(bytes, version) {
  const [total, ecc, blocks] = VERSIONS[version];
  const room = total - ecc * blocks;
  const bits = [];
  const put = (value, length) => { for (let i = length - 1; i >= 0; i -= 1) bits.push((value >> i) & 1); };
  put(4, 4);
  put(bytes.length, version < 10 ? 8 : 16);
  for (const b of bytes) put(b, 8);
  for (let i = 0; i < 4 && bits.length < room * 8; i += 1) bits.push(0);
  while (bits.length % 8) bits.push(0);
  const data = [];
  for (let i = 0; i < bits.length; i += 8) data.push(parseInt(bits.slice(i, i + 8).join(''), 2));
  for (let pad = 0xec; data.length < room; pad ^= 0xfd) data.push(pad);
  // الكتل القصيرة أولًا، ثم تتداخل كلماتها
  const short = Math.floor(room / blocks), longer = room % blocks;
  const parts = [];
  for (let i = 0, at = 0; i < blocks; i += 1) { const size = short + (i >= blocks - longer ? 1 : 0); parts.push(data.slice(at, at + size)); at += size; }
  const codes = parts.map((p) => correction(p, ecc));
  const out = [];
  for (let i = 0; i <= short; i += 1) for (const p of parts) if (i < p.length) out.push(p[i]);
  for (let i = 0; i < ecc; i += 1) for (const c of codes) out.push(c[i]);
  return out;
}

const MASKS = [(r, c) => (r + c) % 2 === 0, (r) => r % 2 === 0, (r, c) => c % 3 === 0, (r, c) => (r + c) % 3 === 0, (r, c) => (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0, (r, c) => ((r * c) % 2) + ((r * c) % 3) === 0, (r, c) => (((r * c) % 2) + ((r * c) % 3)) % 2 === 0, (r, c) => (((r + c) % 2) + ((r * c) % 3)) % 2 === 0];

/** بقايا القسمة على كثير حدود: معلومات الشكل (0x537) والإصدار (0x1f25). */
function check(value, poly, degree) { let v = value << degree; for (let i = 31 - Math.clz32(v); i >= degree; i = 31 - Math.clz32(v)) v ^= poly << (i - degree); return (value << degree) | v; }

function penalty(grid) {
  const n = grid.length;
  let score = 0, dark = 0;
  const lines = [...grid, ...grid.map((_, c) => grid.map((row) => row[c]))];
  for (const line of lines) {
    let run = 1;
    for (let i = 1; i <= n; i += 1) { if (i < n && line[i] === line[i - 1]) { run += 1; continue; } if (run >= 5) score += run - 2; run = 1; }
    const text = line.join('');
    for (const pattern of ['10111010000', '00001011101']) for (let at = text.indexOf(pattern); at >= 0; at = text.indexOf(pattern, at + 1)) score += 40;
  }
  for (let r = 0; r < n; r += 1) for (let c = 0; c < n; c += 1) {
    dark += grid[r][c];
    if (r && c && grid[r][c] === grid[r - 1][c] && grid[r][c] === grid[r][c - 1] && grid[r][c] === grid[r - 1][c - 1]) score += 3;
  }
  return score + Math.floor(Math.abs((dark * 20) / (n * n) - 10)) * 10;
}

/** @returns {number[][]|null} مصفوفة 0 و1 بلا هامش، أو null لنص أطول مما يسعه. */
export function qrMatrix(text) {
  const bytes = [...new TextEncoder().encode(String(text ?? ''))];
  let version = 1;
  while (version <= 10 && bytes.length > VERSIONS[version][0] - VERSIONS[version][1] * VERSIONS[version][2] - (version < 10 ? 2 : 3)) version += 1;
  if (!bytes.length || version > 10) return null;
  const n = 17 + version * 4;
  const base = Array.from({ length: n }, () => new Array(n).fill(null));
  const set = (r, c, v) => { if (r >= 0 && c >= 0 && r < n && c < n) base[r][c] = v ? 1 : 0; };
  for (const [r0, c0] of [[0, 0], [0, n - 7], [n - 7, 0]]) for (let r = -1; r < 8; r += 1) for (let c = -1; c < 8; c += 1) { const d = Math.max(Math.abs(r - 3), Math.abs(c - 3)); set(r0 + r, c0 + c, d !== 2 && d !== 4); }
  for (const r0 of ALIGN[version]) for (const c0 of ALIGN[version]) if (base[r0][c0] === null) for (let r = -2; r < 3; r += 1) for (let c = -2; c < 3; c += 1) set(r0 + r, c0 + c, Math.max(Math.abs(r), Math.abs(c)) !== 1);
  for (let i = 8; i < n - 8; i += 1) { set(6, i, i % 2 === 0); set(i, 6, i % 2 === 0); }
  const format = (grid, bits) => {
    for (let i = 0; i < 15; i += 1) {
      const v = (bits >> i) & 1;
      grid[i < 6 ? i : i < 8 ? i + 1 : n - 15 + i][8] = v;
      grid[8][i < 8 ? n - 1 - i : i === 8 ? 7 : 14 - i] = v;
    }
    grid[n - 8][8] = 1;
  };
  format(base, 0);
  if (version >= 7) { const bits = check(version, 0x1f25, 12); for (let i = 0; i < 18; i += 1) { const r = Math.floor(i / 3), c = n - 11 + (i % 3), v = (bits >> i) & 1; base[r][c] = v; base[c][r] = v; } }
  // البيانات: عمودان عمودان من اليمين، صعودًا ثم نزولًا
  const fixed = base.map((row) => row.map((v) => v !== null));
  const bits = codewords(bytes, version).flatMap((w) => Array.from({ length: 8 }, (_, i) => (w >> (7 - i)) & 1));
  let at = 0, up = true;
  for (let right = n - 1; right > 0; right -= 2, up = !up) {
    if (right === 6) right = 5;
    for (let i = 0; i < n; i += 1) for (const c of [right, right - 1]) { const r = up ? n - 1 - i : i; if (!fixed[r][c]) base[r][c] = bits[at++] ?? 0; }
  }
  let best = null, low = Infinity;
  MASKS.forEach((mask, m) => {
    const grid = base.map((row, r) => row.map((v, c) => (fixed[r][c] ? v : v ^ (mask(r, c) ? 1 : 0))));
    format(grid, check(m, 0x537, 10) ^ 0x5412); // مستوى M = 00
    const score = penalty(grid);
    if (score < low) { low = score; best = grid; }
  });
  return best;
}

/** الرمز بهامشه الأبيض على لوحة: بكسل لكل مربع، ويكبّره المتصفح بلا تنعيم. أسود على أبيض كما تقرؤه كل كاميرا. */
export function qrCanvas(text, canvas = document.createElement('canvas')) {
  const grid = qrMatrix(text);
  const pen = grid && canvas.getContext?.('2d');
  if (!pen) return null;
  canvas.width = canvas.height = grid.length + 8;
  pen.fillStyle = '#fff';
  pen.fillRect(0, 0, canvas.width, canvas.height);
  pen.fillStyle = '#000';
  grid.forEach((row, r) => row.forEach((v, c) => { if (v) pen.fillRect(c + 4, r + 4, 1, 1); }));
  return canvas;
}
