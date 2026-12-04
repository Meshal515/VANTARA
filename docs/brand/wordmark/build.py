"""يبني الشعار النصي «فانتارا / VANTARA» من صورة المالك المعتمدة (source.png).

الخطوات:
  1. تكبير ×4 بتنعيم ثم عتبة، لحواف نظيفة.
  2. العربي: قص شرائح عمودية خفيفة فقط (كشيدة التاء، رأس الفاء)، بلا مط.
  3. الإنجليزي: فصل كل حرف، تثقيل خفيف، ثم تباعد بمسافة صافية ثابتة بين الحروف.
  4. تتبّع بـpotrace إلى SVG.
التشغيل: python3 docs/brand/wordmark/build.py  (يحتاج numpy وopencv وpotrace)
"""
import subprocess, tempfile, json, re
from pathlib import Path
import numpy as np, cv2

HERE = Path(__file__).parent
K = 4                                    # التكبير

# ── إعدادات التعديل (بكسلات الصورة الأصلية) ──
KASHIDA_CUT = (400, 428)                 # قص 28 من كشيدة التاء (كانت 106)
FEH_CUT = (850, 858)                     # قص 8 من رأس الفاء (كان 128)
FEH_DOT = (830, 885, 70, 125)            # x0, x1, y0, y1: نقطة الفاء تُرفع ثم تُعاد فوق المنتصف
LAT_BOLD = 2.0                           # تثقيل الإنجليزي بكل جهة
GAP = 18                                 # المسافة الصافية بين حرفين (أصغر مسافة بينهما)
PAIR = {'NT': 1.25}                      # تصحيح بصري لأزواج الأعمدة القائمة
BBOX_GAP = 22                            # البديل (ب): بلا تداخل أفقي إطلاقًا


def load():
    im = cv2.imread(str(HERE / 'source.png'), cv2.IMREAD_UNCHANGED)
    g = cv2.cvtColor(im[..., :3], cv2.COLOR_BGR2GRAY)
    big = cv2.resize(g, None, fx=K, fy=K, interpolation=cv2.INTER_CUBIC)
    big = cv2.GaussianBlur(big, (0, 0), K * 0.45)
    return (big > 128).astype(np.uint8)


def arabic(a):
    band = a[60 * K:285 * K].copy()
    x0, x1, y0, y1 = (v * K for v in FEH_DOT)
    dot = band[y0 - 60 * K:y1 - 60 * K, x0:x1].copy()
    band[y0 - 60 * K:y1 - 60 * K, x0:x1] = 0
    ys, xs = np.nonzero(dot)
    dot_cx = x0 + (xs.min() + xs.max()) / 2
    keep = np.ones(band.shape[1], bool)
    for c0, c1 in (KASHIDA_CUT, FEH_CUT):
        keep[c0 * K:c1 * K] = False
    out = band[:, keep]
    # مركز رأس الفاء القديم 852 والجديد بعد القص؛ النقطة تحافظ على إزاحتها عن المركز
    def newx(x):
        return int(keep[:x].sum())
    head_old = (788 * K + 916 * K) / 2
    head_new = (newx(788 * K) + newx(916 * K)) / 2
    cx = dot_cx - head_old + head_new
    dx = int(round(cx - dot.shape[1] / 2))
    out[y0 - 60 * K:y1 - 60 * K, dx:dx + dot.shape[1]] |= dot
    return crop(out)


def crop(m):
    ys, xs = np.nonzero(m)
    return m[ys.min():ys.max() + 1, xs.min():xs.max() + 1]


def latin_letters(a):
    band = a[285 * K:440 * K].copy()
    n, lab, st, _ = cv2.connectedComponentsWithStats(band)
    comps = sorted([i for i in range(1, n) if st[i][4] > 2000 * K], key=lambda i: st[i][0])
    letters = []
    for i in comps:
        m = (lab == i).astype(np.uint8)
        if st[i][2] > 250 * K:           # الـA والـN ملتصقتان: نفصلهما بالتآكل ثم الإسناد للأقرب
            e = m.copy()
            for _ in range(60):
                e = cv2.erode(e, np.ones((3, 3), np.uint8))
                k, l2, s2, _ = cv2.connectedComponentsWithStats(e)
                big = [j for j in range(1, k) if s2[j][4] > 500 * K]
                if len(big) >= 2:
                    break
            seeds = sorted(big, key=lambda j: s2[j][0])[:2]
            d = [cv2.distanceTransform(1 - (l2 == j).astype(np.uint8), cv2.DIST_L2, 5) for j in seeds]
            first = (d[0] <= d[1]) & (m > 0)
            letters += [first.astype(np.uint8), ((~first) & (m > 0)).astype(np.uint8)]
        else:
            letters.append(m)
    r = int(round(LAT_BOLD * K))
    ker = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (2 * r + 1, 2 * r + 1))
    pad = r + 2
    out = []
    for m in letters:
        m = np.pad(m, pad)
        m = cv2.dilate(m, ker)
        ys, xs = np.nonzero(m)
        out.append((m[:, xs.min():xs.max() + 1], ys.min() - pad))
    return out


def place(letters, names, mode):
    """يرجع إزاحة x لكل حرف. nest: أصغر مسافة ثنائية الأبعاد = GAP. bbox: لا تداخل أفقي."""
    H = max(m.shape[0] for m, _ in letters)
    rows = [np.pad(m, ((0, H - m.shape[0]), (0, 0))) for m, _ in letters]
    xs = [0]
    for i in range(1, len(rows)):
        L, R = rows[i - 1], rows[i]
        pair = names[i - 1] + names[i]
        if mode == 'bbox':
            xs.append(xs[-1] + L.shape[1] + int(BBOX_GAP * K * PAIR.get(pair, 1)))
            continue
        g = int(round(GAP * K * PAIR.get(pair, 1)))
        ker = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (2 * g + 1, 2 * g + 1))
        Ld = cv2.dilate(np.pad(L, ((0, 0), (0, g + 2))), ker)
        lo, hi = 0, L.shape[1] + g + 2
        while lo < hi:                   # أصغر إزاحة لا يلمس فيها R منطقة L الممددة
            mid = (lo + hi) // 2
            w = min(R.shape[1], Ld.shape[1] - mid)
            hit = w > 0 and (Ld[:, mid:mid + w] & R[:, :w]).any()
            lo, hi = (mid + 1, hi) if hit else (lo, mid)
        xs.append(xs[-1] + lo)
    W = xs[-1] + rows[-1].shape[1]
    canvas = np.zeros((H, W), np.uint8)
    for x, r in zip(xs, rows):
        canvas[:, x:x + r.shape[1]] |= r
    return crop(canvas)


def trace(m, name):
    """potrace: يرجع (d, w, h) بوحدات بكسل الصورة الأصلية."""
    with tempfile.TemporaryDirectory() as t:
        pbm = Path(t) / 'in.pbm'
        h, w = m.shape
        bits = np.packbits(m.astype(np.uint8), axis=1)
        pbm.write_bytes(f'P4\n{w} {h}\n'.encode() + bits.tobytes())
        svg = Path(t) / 'o.svg'
        subprocess.run(['potrace', str(pbm), '-s', '-o', str(svg), '--flat', '-t', '8', '-a', '1.1', '-O', '0.4',
                        '-u', '10'], check=True)
        s = svg.read_text()
    d = ' '.join(re.findall(r' d="([^"]+)"', s))
    tr = re.search(r'transform="translate\(([-\d.]+),([-\d.]+)\) scale\(([-\d.]+),([-\d.]+)\)"', s)
    return {'d': d, 'tr': [float(v) for v in tr.groups()], 'w': w / K, 'h': h / K, 'name': name}


if __name__ == '__main__':
    a = load()
    ar = arabic(a)
    letters = latin_letters(a)
    names = list('VANTARA')
    assert len(letters) == 7, len(letters)
    res = {'ar': trace(ar, 'ar'), 'lat': trace(place(letters, names, 'nest'), 'lat'),
           'latB': trace(place(letters, names, 'bbox'), 'latB')}
    (HERE / 'paths.json').write_text(json.dumps(res))
    for k, v in res.items():
        print(k, round(v['w']), round(v['h']), len(v['d']))
