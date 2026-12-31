#!/usr/bin/env python3
# حصة البنفسجي في بكسلات الصور (صبغة 245 إلى 310، تشبع فوق 12%).
#   python3 tools/agent/purple-pixels.py --write            الصور المشحونة: يكتب tools/agent/shipped-images.json (يقرؤه الحارس)
#   python3 tools/agent/purple-pixels.py صورة [صورة…]        لقطات شاشات: مع <اسم>.json بمستطيلات الأغلفة تُحجب قبل القياس
import hashlib, json, os, re, subprocess, sys
import numpy as np
from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
ROOTS = ['apps/web', 'apps/desktop', 'apps/web-closed', 'android/app/src/main', 'android/app/src/debug', 'services/sync-worker/src', 'packages']
SKIP = re.compile(r'(^|/)(node_modules|test|tests|test-support|fixtures|dist|build)(/|$)|\.test\.')
IMG = re.compile(r'\.(png|webp|jpe?g|gif|avif|ico)$', re.I)


def purple(im, keep=None):
    a = np.asarray(im.convert('RGBA')).astype(float)
    r, g, b, al = a[..., 0], a[..., 1], a[..., 2], a[..., 3] > 40
    if keep is not None: al = al & keep
    mx = a[..., :3].max(2); d = mx - a[..., :3].min(2); dd = np.where(d > 0, d, 1)
    h = np.where(mx == r, ((g - b) / dd) % 6, np.where(mx == g, (b - r) / dd + 2, (r - g) / dd + 4)) * 60
    p = (h >= 245) & (h <= 310) & (d >= 8) & (d / np.where(mx > 0, mx, 1) > .12) & al
    return p, float(p.sum() / max(1, al.sum()))


if __name__ == '__main__':
    args = sys.argv[1:]
    if args == ['--write']:
        out = {}
        for root in ROOTS:
            for base, dirs, files in os.walk(os.path.join(ROOT, root)):
                for f in files:
                    full = os.path.join(base, f); rel = os.path.relpath(full, ROOT).replace(os.sep, '/')
                    if SKIP.search(rel) or not IMG.search(rel): continue
                    out[rel] = {'sha': hashlib.sha256(open(full, 'rb').read()).hexdigest()[:16], 'purple': round(purple(Image.open(full))[1], 4)}
        with open(os.path.join(ROOT, 'tools/agent/shipped-images.json'), 'w') as fh: fh.write(json.dumps(dict(sorted(out.items())), indent=1) + '\n')
        print(len(out), 'صورة')
    else:
        for path in args:
            im = Image.open(path); keep = None; meta = re.sub(r'-(on|off)\.png$', '.json', path)
            if meta != path and os.path.exists(meta):
                m = json.load(open(meta)); s = m['scale']; keep = np.ones((im.height, im.width), bool)
                for x0, y0, x1, y1 in m['art']: keep[max(0, int(y0 * s) - 2):int(y1 * s) + 3, max(0, int(x0 * s) - 2):int(x1 * s) + 3] = False
            p, share = purple(im, keep); ys, xs = np.where(p)
            print(f"{share * 100:6.3f}%  {os.path.basename(path)}" + (f"  أول موضع {xs.min()},{ys.min()} إلى {xs.max()},{ys.max()}" if len(xs) else ''))
