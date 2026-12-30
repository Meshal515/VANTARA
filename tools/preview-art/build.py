"""يبني صور المعاينة الحية من أعمال مفتوحة الرخصة: قص، ومعالجة حبر ونقاط للمانجا. الاستعمال: build.py <مجلد المصادر> <مجلد الناتج>"""
import sys, os, json, subprocess
from PIL import Image, ImageFilter, ImageOps, ImageChops, ImageDraw
HERE = os.path.dirname(os.path.abspath(__file__))
SRC, OUT = sys.argv[1:3]
items = json.load(open(os.path.join(HERE, 'sources.json'), encoding='utf8'))['items']

def fetch(url):
    p = os.path.join(SRC, url.rsplit('/', 1)[1])
    if not os.path.exists(p): subprocess.run(['curl', '-sSfL', '--retry', '3', '-o', p, url], check=True)
    return Image.open(p).convert('RGB')

def crop(im, cx, cy, h, w, ratio):
    """مستطيل بنسبة ratio (عرض/ارتفاع) مركزه (cx,cy) وارتفاعه h من ارتفاع الصورة، يبقى داخلها."""
    H = im.height * h; W = H * ratio
    if W > im.width: W = im.width; H = W / ratio
    x = min(max(im.width * cx - W / 2, 0), im.width - W); y = min(max(im.height * cy - H / 2, 0), im.height - H)
    return im.crop((round(x), round(y), round(x + W), round(y + H)))

def tone(im, keep=None):
    """مانجا: أسود حبر وأبيض ورق، والرمادي نقاط شاشة. keep='red' يبقي الأحمر لونًا وحيدًا."""
    g = ImageOps.autocontrast(ImageOps.grayscale(im), cutoff=(2, 3))
    s = 4; W, H = im.size
    dots = Image.new('L', (W, H)); px = dots.load(); import math
    step = 5.2; c = math.cos(math.pi / 4)
    for y in range(H):
        for x in range(W):
            u, v = (x * c - y * c) / step, (x * c + y * c) / step
            px[x, y] = int(127 + 60 * (math.cos(2 * math.pi * u) + math.cos(2 * math.pi * v)))
    soft = g.filter(ImageFilter.GaussianBlur(1.1))
    half = ImageChops.subtract(ImageChops.add(soft, soft.point(lambda v: 0)), dots.point(lambda v: 0))
    ht = Image.composite(Image.new('L', (W, H), 255), Image.new('L', (W, H), 60), ImageChops.subtract(soft, dots, 0.12, 128))
    # المناطق الفاتحة ورق، والغامقة حبر، وما بينهما نقاط؛ والأصل يبقى تحتها حتى لا تضيع الملامح
    mid = soft.point(lambda v: max(0, 255 - abs(v - 128) * 4))
    base = g.point(lambda v: 8 if v < 46 else 250 if v > 186 else int(8 + (v - 46) / 140 * 242))
    out = Image.composite(Image.blend(base, ht, 0.42), base, mid)
    edge = ImageOps.invert(g.filter(ImageFilter.FIND_EDGES)).point(lambda v: 255 if v > 214 else int(v * .55)).filter(ImageFilter.GaussianBlur(.5))
    out = ImageChops.multiply(out, edge).convert('RGB')
    if keep == 'red':
        h, sat, v = im.convert('HSV').split()
        m = h.point(lambda a: 255 if a < 14 or a > 240 else 0); m = ImageChops.multiply(m, sat.point(lambda a: 0 if a < 128 else min(255, (a - 128) * 5)))
        m = m.filter(ImageFilter.MedianFilter(5)).filter(ImageFilter.GaussianBlur(1.6))
        out = Image.composite(ImageChops.multiply(Image.merge('RGB', [out.getchannel(0).point(lambda a: min(255, a + 90))] * 1 + [out.getchannel(0).point(lambda a: int(a * .45))] * 2), Image.new('RGB', im.size, (226, 66, 58))), out, m)
    return out

os.makedirs(OUT, exist_ok=True); total = 0
for it in items:
    if "url" not in it: continue  # من المالك: ملفه في التطبيق هو الأصل المعتمد
    im = fetch(it['url'])
    if it.get('trim'): l, t, r, b = it['trim']; im = im.crop((round(im.width * l), round(im.height * t), round(im.width * r), round(im.height * b)))
    star = False  # أعمال الوجه الثلاثة من المالك
    for kind, ratio, size in (('cover', 2 / 3, (560, 840) if star else (360, 540)), ('wide', 16 / 9, (1440, 810) if star else (768, 432))):
        c = crop(im, *it[kind], None, ratio).resize(size, Image.LANCZOS)
        if it.get('tone'): c = tone(c, it.get('keep'))
        p = os.path.join(OUT, f"{it['key']}-{kind}.webp"); c.save(p, 'WEBP', quality=(74 if star else 70) - (18 if it.get('tone') else 0), method=6); total += os.path.getsize(p)
print(round(total / 1024), 'KB')
