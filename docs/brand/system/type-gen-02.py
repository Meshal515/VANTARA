"""يولّد docs/brand/system/type-test-02.html: فانتارا وVANTARA بروح الشعار البصرية.

المبدأ: كل حرف خطوط بعرض متغير (تنتفخ وتضيق كعنق الحصان وأذنه)، ثم تنعيم
من الداخل (ملء الزوايا المقعرة) ومن الخارج (تدوير الزوايا المحدبة).
التشغيل: python3 docs/brand/system/type-gen-02.py  (يحتاج shapely)
"""
import math
from pathlib import Path
from shapely.geometry import Point, Polygon, MultiPolygon
from shapely.ops import unary_union
from shapely import affinity

T = math.tan(math.radians(32.5))


def bez(p0, p1, p2, p3, n=40):
    out = []
    for i in range(n + 1):
        t = i / n
        a, b, c, d = (1 - t) ** 3, 3 * (1 - t) ** 2 * t, 3 * (1 - t) * t ** 2, t ** 3
        out.append((a * p0[0] + b * p1[0] + c * p2[0] + d * p3[0], a * p0[1] + b * p1[1] + c * p2[1] + d * p3[1]))
    return out


def stroke(pts, w0, w1=None, ease=1.0):
    """خط بعرض يتدرج من w0 إلى w1 على طول المسار."""
    w1 = w0 if w1 is None else w1
    n = len(pts) - 1
    circles = [Point(p).buffer(max((w0 + (w1 - w0) * (i / n) ** ease) / 2, 1), 32) for i, p in enumerate(pts)]
    return unary_union([circles[i].union(circles[i + 1]).convex_hull for i in range(n)])


def soft(g, inner, outer):
    """ناعم من الداخل ثم من الخارج."""
    if inner:
        g = g.buffer(inner, 48).buffer(-inner, 48)
    if outer:
        g = g.buffer(-outer, 48).buffer(outer, 48)
    return g


def dot(cx, cy, s=96, r=30):
    h, k = s / 2, s / 2 * T
    p = Polygon([(cx - h - k, cy - h), (cx + h - k, cy - h), (cx + h + k, cy + h), (cx - h + k, cy + h)])
    return soft(p, 0, r)


def svg_path(g):
    polys = g.geoms if isinstance(g, MultiPolygon) else [g]
    d = []
    for p in polys:
        for ring in [p.exterior, *p.interiors]:
            c = list(ring.coords)
            d.append('M' + 'L'.join(f'{x:.1f} {-y:.1f}' for x, y in c[:-1]) + 'Z')
    return ''.join(d)


# ═══ العربي: فانتارا ═══ (y للأعلى، خط القاعدة 0، الألف 720)
S, B = 104, 82          # عرض الساق، عرض خط الوصل

def alef(x, top=720):
    # رأس مقطوع بميل الشعار، وساق تضيق قليلًا نحو القاعدة
    return Polygon([(x - S / 2, top), (x + S / 2, top - S * T), (x + S / 2 - 7, 0), (x - S / 2 + 7, 0)])

def tooth(x, top):
    return Polygon([(x - 45, top), (x + 45, top - 90 * T), (x + 43, 0), (x - 43, 0)])

def base(x0, x1):
    return stroke([(x0, B / 2), (x1, B / 2)], B)

ar = []
# ا منفصلة
ar.append(alef(60))
# ر: ساق قصيرة تنعطف بمنحنى العنق إلى ذيل يضيق حتى طرف ناعم كالأذن
reh = unary_union([tooth(300, 330),
                   stroke([(300, 60)] + bez((300, 60), (300, -110), (220, -230), (40, -260), 50), 92, 10, 1.6)])
ar.append(reh)
# ا ـتـ ـنـ: ألف نهائية، تاء وسطى، نون أولى على وصلة واحدة
ar += [alef(480), tooth(660, 330), tooth(840, 350), base(480, 870)]
# ا ـف: ألف نهائية وفاء أولى
feh_loop = affinity.rotate(Point(0, 0).buffer(1, 64), 0)
outer = affinity.scale(Point(1200, 175).buffer(1, 96), 125, 135)
inner = affinity.scale(Point(1205, 190).buffer(1, 96), 50, 62)
feh = outer.difference(inner)
ar += [alef(1030), feh, base(1030, 1220)]
AR = soft(unary_union(ar), 20, 26)
AR = unary_union([AR, dot(1200, 440), dot(845, 530), dot(605, 450), dot(715, 450)])
AR_BOX = (-60, -790, 1460, 1120)  # x0, y0, w, h بإحداثيات SVG

# ═══ اللاتيني: VANTARA ═══
W = 700 * T
L = 158                 # عرض الذراع
def V(x):
    return Polygon([(x, 700), (x + L + 12, 700), (x + W, 700 - (W - L) / T),
                    (x + 2 * W - L, 700), (x + 2 * W, 700), (x + W, 0)])
def A(x):
    a = Polygon([(x, 0), (x + W, 700), (x + 2 * W, 0), (x + 2 * W - L, 0), (x + W, (W - L) / T), (x + L, 0)])
    bar = Polygon([(x + L + 120 * T - 30, 130), (x + L + 230 * T - 20, 230), (x + 2 * W - L - 230 * T + 20, 230), (x + 2 * W - L - 120 * T + 30, 130)])
    return unary_union([a, bar])
def N(x):
    return Polygon([(x, 0), (x, 700), (x + L, 700), (x + W, 700 - (W - L) / T), (x + W, 700), (x + W + L, 700),
                    (x + W + L, 0), (x + W, 0), (x + L, (W - L) / T), (x + L, 0)])
def Tt(x):
    return Polygon([(x, 700), (x + 600, 700), (x + 600, 575), (x + 373, 575), (x + 373, 0), (x + 227, 0), (x + 227, 575), (x, 575)])
def R(x):
    stem = Polygon([(x, 0), (x, 700), (x + 150, 700), (x + 150, 0)])
    bowl = stroke(bez((x + 120, 628), (x + 470, 640), (x + 470, 330), (x + 120, 335), 50), 145)
    leg = stroke([(x + 300, 360), (x + 520, 40)], 150, 150)
    return unary_union([stem, bowl, leg])

pos = [('V', 0), ('A', W + 80), ('N', 3 * W + 150), ('T', 4 * W + 370), ('A', 4 * W + 370 + 428), ('R', 6 * W + 860), ('A', 6 * W + 860 + 600)]
fn = {'V': V, 'A': A, 'N': N, 'T': Tt, 'R': R}
LAT = soft(unary_union([fn[g](x) for g, x in pos]), 22, 30)
lw = 6 * W + 860 + 600 + 2 * W
LAT_BOX = (-40, -760, lw + 80, 820)

ar_d, lat_d = svg_path(AR), svg_path(LAT)

html = Path(__file__).with_name('type-test-02.tpl.html').read_text(encoding='utf-8')
html = html.replace('__AR__', ar_d).replace('__LAT__', lat_d)
html = html.replace('__ARBOX__', ' '.join(f'{v:.0f}' for v in AR_BOX)).replace('__LATBOX__', ' '.join(f'{v:.0f}' for v in LAT_BOX))
html = html.replace('__LATW__', f'{LAT_BOX[2]:.0f}/{LAT_BOX[3]:.0f}')
Path(__file__).with_name('type-test-02.html').write_text(html, encoding='utf-8')
print('ok', len(ar_d), len(lat_d))
