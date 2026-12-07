"""يتتبّع أيقونات المالك من صورها (قناة الشفافية) إلى مسارات بشبكة 24، بلا رسم تقريبي.
التشغيل: python3 docs/brand/icons/trace.py"""
import json, re, subprocess, tempfile
from pathlib import Path
import numpy as np, cv2
from PIL import Image
from svgpathtools import parse_path, Path as SPath, Line, CubicBezier
HERE = Path(__file__).parent
SRC = {'grid': 'owner-sections.png', 'library': 'owner-library.png', 'discover': 'owner-discover.png', 'friends': 'owner-friends.png'}
out = {}
tmp = Path(tempfile.mkdtemp())
for k, f in SRC.items():
    al = np.asarray(Image.open(HERE / f).convert('RGBA'))[:, :, 3]
    m = (al > 128).astype('uint8')
    n, lab, st, _ = cv2.connectedComponentsWithStats(m, 8)
    keep = np.zeros_like(m)
    for i in range(1, n):
        if st[i, 4] > 3000:
            keep[lab == i] = 1
    H = keep.shape[0]
    Image.fromarray(np.where(keep, 0, 255).astype('uint8')).save(tmp / f'{k}.pbm')
    subprocess.run(['potrace', str(tmp / f'{k}.pbm'), '-b', 'svg', '-o', str(tmp / f'{k}.svg'), '--turdsize', '50', '--alphamax', '1.0', '--opttolerance', '0.3', '--flat'], check=True)
    d = ' '.join(re.findall(r' d="([^"]+)"', (tmp / f'{k}.svg').read_text()))
    tr = lambda z: complex(z.real * 0.1, H - z.imag * 0.1)
    segs = [Line(tr(s.start), tr(s.end)) if isinstance(s, Line) else CubicBezier(*[tr(c) for c in s.bpoints()]) for s in parse_path(d)]
    P = SPath(*segs)
    x0, x1, y0, y1 = P.bbox()
    P = P.translated(complex(-(x0 + x1) / 2, -(y0 + y1) / 2)).scaled(20.0 / max(x1 - x0, y1 - y0)).translated(complex(12, 12))
    out[k] = re.sub(r'(-?\d+\.\d+)', lambda mm: f'{float(mm.group(1)):.2f}', P.d())
    print(k, 'parts', int(sum(st[1:, 4] > 3000)))
(HERE / 'owner-traced.json').write_text(json.dumps(out))
