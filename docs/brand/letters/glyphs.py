"""حروف VANTARA مشتقة من الشعار النصي المعتمد (docs/brand/wordmark).

الوحدات وحدات الصورة الأصلية للشعار: الساق 40، خط القاعدة 38،
الألف 162، السن 107، النقطة دائرة 39 والفراغ بين نقطتين 6،
الحرف اللاتيني الكبير 121، والميل θ = 32.5°.

قاعدة الزوايا (من الشعار نفسه):
  - العليا اليسرى ناعمة كبيرة (B)، والعليا اليمنى حادة (s).
  - الأطراف السفلية الخارجية ناعمة كبيرة.
  - الالتقاء الداخلي بتدوير صغير (RC).
y للأعلى، وخط القاعدة 0.
"""
import math
from shapely.geometry import Polygon, Point
from shapely.ops import unary_union

S, BB, TH, AH, DSC, CAP = 40, 38, 107, 162, -105, 121
B, s, RC = 26, 4, 7
HT = 27                                   # الأفقي في الحروف ذات الطوابق الثلاثة (E S B)
T = math.tan(math.radians(32.5))
DW = S / math.cos(math.radians(32.5))     # عرض الذراع المائل أفقيًا
DOT, DGAP = 39, 6


def rpoly(pts, n=14):
    """مضلع بنصف قطر لكل رأس: [(x, y, r), ...]."""
    out = []
    m = len(pts)
    for i in range(m):
        ax, ay, _ = pts[i - 1]
        px, py, r = pts[i]
        cx, cy, _ = pts[(i + 1) % m]
        ux, uy = ax - px, ay - py
        vx, vy = cx - px, cy - py
        lu, lv = math.hypot(ux, uy), math.hypot(vx, vy)
        ux, uy, vx, vy = ux / lu, uy / lu, vx / lv, vy / lv
        cos = max(-1, min(1, ux * vx + uy * vy))
        phi = math.acos(cos)
        if r <= 0 or phi < 1e-3 or phi > math.pi - 1e-3:
            out.append((px, py))
            continue
        t = min(r / math.tan(phi / 2), lu * 0.5, lv * 0.5)
        r = t * math.tan(phi / 2)
        p1 = (px + ux * t, py + uy * t)
        p2 = (px + vx * t, py + vy * t)
        bx, by = ux + vx, uy + vy
        lb = math.hypot(bx, by)
        d = r / math.sin(phi / 2)
        ox, oy = px + bx / lb * d, py + by / lb * d
        a1 = math.atan2(p1[1] - oy, p1[0] - ox)
        a2 = math.atan2(p2[1] - oy, p2[0] - ox)
        da = (a2 - a1 + math.pi) % (2 * math.pi) - math.pi
        for k in range(n + 1):
            a = a1 + da * k / n
            out.append((ox + r * math.cos(a), oy + r * math.sin(a)))
    return Polygon(out).buffer(0)


def rect(x0, y0, x1, y1, tl=s, tr=s, br=s, bl=s):
    return rpoly([(x0, y0, bl), (x1, y0, br), (x1, y1, tr), (x0, y1, tl)])


def dot(cx, cy):
    return Point(cx, cy).buffer(DOT / 2, 32)


def dots(cx, cy, n):
    o = (DOT + DGAP) / 2
    if n == 1:
        return [dot(cx, cy)]
    if n == 2:
        return [dot(cx - o, cy), dot(cx + o, cy)]
    return [dot(cx - o, cy), dot(cx + o, cy), dot(cx, cy + DOT + DGAP - 6)]


def ring(x0, y0, x1, y1, tl=B, tr=8, br=B, bl=s, top=31, bot=BB, left=34, right=38, cr=6):
    return rect(x0, y0, x1, y1, tl, tr, br, bl).difference(
        rect(x0 + left, y0 + bot, x1 - right, y1 - top, cr, cr, cr, cr))


ABOVE = TH + 8 + DOT / 2          # مركز نقطة فوق السن
BELOW = -8 - DOT / 2              # مركز نقطة تحت خط القاعدة


def reh_poly(x0=0, top=TH):
    # ساق تنزل ثم تنعطف يسارًا بمنحنى كبير، وطرف الذيل مقطوع بميل θ
    return rpoly([(x0 + 60, top, B), (x0 + 100, top, s), (x0 + 100, -29, 46), (x0, -29, s),
                  (x0 + 31 * T, 2, s), (x0 + 60, 6, 22)])


def bowl(x0, x1, wall_top=40, right_top=None):
    """كأس تحت السطر: جدار أيسر قصير، قاع، وجدار أيمن."""
    parts = [rect(x0, DSC, x0 + S, wall_top, tl=B, bl=B),
             rect(x0, DSC, x1, DSC + BB, bl=B, br=B)]
    if right_top is not None:
        parts.append(rect(x1 - S, DSC, x1, right_top, tl=B, br=B))
    return parts


def beh_body(w=220):
    return [rect(0, 0, w, BB, bl=B, br=B), rect(0, 0, S, 72, tl=B, bl=B), rect(w - S, 0, w, TH, tl=B, br=B)]


def hamza(x, y, k=1.0):
    t, r = 22 * k, 12 * k
    return [rect(x, y, x + t, y + 64 * k, tl=r, bl=r), rect(x, y + 64 * k - t, x + 50 * k, y + 64 * k, tl=r, br=r),
            rect(x, y, x + 58 * k, y + t, bl=r, br=r)]


# ═══ العربي: الأشكال المنفصلة ═══
def AR():
    g = {}
    g['ا'] = ([rect(0, 0, S, AH, tl=B, br=B)], [])
    for ch, n, pos in (('ب', 1, 'b'), ('ت', 2, 'a'), ('ث', 3, 'a')):
        g[ch] = (beh_body(), dots(110, ABOVE if pos == 'a' else BELOW, n))
    C = [rect(0, 67, 170, TH, tl=B), rect(0, DSC, S, TH, tl=B, bl=B), rect(0, DSC, 215, DSC + BB, bl=B, br=B)]
    g['ج'] = (C, dots(112, -16, 1))
    g['ح'] = (C, [])
    g['خ'] = (C, dots(100, ABOVE, 1))
    D = [rect(80, 0, 120, TH, tl=B, br=B), rect(0, 0, 120, BB, bl=B)]
    g['د'] = (D, [])
    g['ذ'] = (D, dots(100, ABOVE, 1))
    g['ر'] = ([reh_poly()], [])
    g['ز'] = ([reh_poly()], dots(80, ABOVE, 1))
    SEEN = [rect(330, 0, 370, 80, tl=B, br=B), rect(260, 0, 300, 80, tl=B), rect(190, DSC, 230, 80, tl=B),
            rect(190, 0, 370, BB, br=B)] + bowl(0, 230)
    g['س'] = (SEEN, [])
    g['ش'] = (SEEN, dots(280, 80 + 8 + DOT / 2, 3))
    SAD = [ring(190, 0, 380, TH), rect(130, DSC, 170, 70, tl=B), rect(130, 0, 200, BB)] + bowl(0, 170)
    g['ص'] = (SAD, [])
    g['ض'] = (SAD, dots(285, ABOVE, 1))
    TAH = [ring(0, 0, 200, TH, bl=B), rect(0, 0, S, AH, tl=B, bl=B)]
    g['ط'] = (TAH, [])
    g['ظ'] = (TAH, dots(130, ABOVE, 1))
    AIN = [rect(0, DSC, S, 125, tl=B, bl=B), rect(0, 87, 140, 125, tl=B, br=B), rect(0, 0, 150, BB, br=B),
           rect(0, DSC, 170, DSC + BB, bl=B, br=B)]
    g['ع'] = (AIN, [])
    g['غ'] = (AIN, dots(70, 125 + 8 + DOT / 2, 1))
    g['ف'] = ([rect(0, 0, 248, BB, bl=B, br=B), rect(0, 0, S, 72, tl=B, bl=B), ring(120, 0, 248, TH)],
             dots(184, 142, 1))
    g['ق'] = ([ring(110, 0, 220, TH), rect(110, DSC, 150, 40)] + bowl(0, 150), dots(165, 142, 2))
    g['ك'] = ([rect(200, 0, 240, AH, tl=B, br=B), rect(0, 0, 240, BB, bl=B, br=B), rect(0, 0, S, 72, tl=B, bl=B)]
             + hamza(92, 58, .8), [])
    g['ل'] = ([rect(160, DSC, 200, AH, tl=B, br=B)] + bowl(0, 200), [])
    g['م'] = ([ring(0, 0, 130, 100, top=31, left=34, right=38), rect(0, DSC, S, 20, bl=B)], [])
    g['ن'] = (bowl(0, 200, right_top=80), dots(100, 20, 1))
    g['ه'] = ([ring(0, 0, 150, 125, tl=B, tr=s, br=B, bl=B, top=38, left=38, right=38, cr=10)], [])
    g['ة'] = (g['ه'][0], dots(75, 125 + 8 + DOT / 2, 2))
    g['و'] = ([ring(40, 0, 150, TH), reh_poly(50, 60)], [])
    YEH = [rect(140, 67, 230, TH, tl=B, br=B), rect(140, DSC, 180, TH, tl=B)] + bowl(0, 180)
    g['ى'] = (YEH, [])
    g['ي'] = (YEH, dots(90, DSC - 8 - DOT / 2, 2))
    g['ء'] = (hamza(0, 0), [])
    return g


# ═══ اللاتيني: الكبيرة ═══
def LAT():
    g = {}
    ex = 17                                   # رفع الرأس الافتراضي حتى يصل المنحنى إلى 121
    W = 2 * (CAP + ex) * T
    ci = (W / 2 - DW) / T                     # ارتفاع الالتقاء الداخلي
    g['A'] = [rpoly([(0, 0, B), (W / 2, CAP + ex, 20), (W, 0, s), (W - DW, 0, s), (W / 2, ci, RC), (DW, 0, s)])]
    g['V'] = [rpoly([(0, CAP, B), (DW, CAP, s), (W / 2, CAP - ci, RC), (W - DW, CAP, s), (W, CAP, s), (W / 2, -ex, 20)])]
    g['B'] = [rect(0, 0, 130, CAP, tl=B, tr=B, br=B, bl=B).difference(rect(S, HT, 130 - 38, 47, 5, 5, 5, 5))
              .difference(rect(S, 74, 130 - 38, CAP - HT, 5, 5, 5, 5))]
    g['C'] = [rect(0, 0, S, CAP, tl=B, bl=B), rect(0, CAP - 37, 130, CAP, tl=B), rect(0, 0, 130, BB, bl=B, br=B)]
    g['D'] = [rect(0, 0, 135, CAP, tl=s, tr=B, br=B, bl=B).difference(rect(S, BB, 135 - 40, CAP - 37, 5, 5, 5, 5))]
    g['E'] = [rect(0, 0, S, CAP, tl=B, bl=B), rect(0, CAP - HT, 120, CAP, tl=B), rect(0, 47, 108, 74),
              rect(0, 0, 120, HT, bl=B, br=B)]
    g['F'] = [rect(0, 0, S, CAP, tl=B, bl=B), rect(0, CAP - 37, 120, CAP, tl=B), rect(0, 40, 105, 67)]
    g['G'] = [rect(0, 0, S, CAP, tl=B, bl=B), rect(0, CAP - 37, 140, CAP, tl=B), rect(0, 0, 140, BB, bl=B, br=B),
              rect(100, 0, 140, 64, br=B), rect(78, 30, 140, 64, tl=s)]
    g['H'] = [rect(0, 0, S, CAP, tl=B, bl=B), rect(105, 0, 145, CAP, br=B), rect(0, 42, 145, 79)]
    g['I'] = [rect(0, 0, S, CAP, tl=B, br=B)]
    g['J'] = [rect(75, 0, 115, CAP, br=B), rect(0, 0, 115, BB, bl=B, br=B), rect(0, 0, S, 50, tl=B, bl=B)]
    kx = 62 * T
    g['K'] = [rect(0, 0, S, CAP, tl=B, bl=B),
              rpoly([(S - 4, 52, s), (S + (CAP - 52) * T * 1.1, CAP, s), (S + (CAP - 52) * T * 1.1 + DW, CAP, s), (S + DW - 4, 52, s)]),
              rpoly([(S - 4, 70, s), (S + DW - 4, 70, s), (S + DW - 4 + 70 * T * 1.1, 0, B), (S - 4 + 70 * T * 1.1, 0, s)])]
    g['L'] = [rect(0, 0, S, CAP, tl=B, bl=B), rect(0, 0, 115, BB, bl=B, br=B)]
    g['M'] = [rect(0, 0, S, CAP, tl=B, bl=B), rect(190 - S, 0, 190, CAP, br=B),
              rpoly([(0, CAP, B), (DW, CAP, s), (95, 34, RC), (190 - DW, CAP, s), (190, CAP, s), (95, -12, 16)]).intersection(rect(0, 0, 190, CAP))]
    Wn = 146
    g['N'] = [rect(0, 0, S, CAP, tl=B, bl=B), rpoly([(0, CAP, B), (DW, CAP, s), (Wn, 0, s), (Wn - DW, 0, s)]),
              rect(Wn - S, 0, Wn, CAP, br=B)]
    g['O'] = [rect(0, 0, 145, CAP, tl=B, tr=s, br=B, bl=B).difference(rect(S, BB, 145 - S, CAP - 37, 5, 5, 5, 5))]
    g['P'] = [rect(0, 0, S, CAP, tl=B, bl=B), rect(0, 36, 128, CAP, tl=B, tr=B, br=B).difference(rect(S, 36 + 32, 128 - 38, CAP - 30, 5, 5, 5, 5))]
    g['Q'] = g['O'] + [rpoly([(70, 34, s), (70 + DW, 34, s), (70 + DW + 34 * T, 0, s), (145, 0, B), (145, 34, s)]).intersection(rect(60, 0, 170, 40))]
    g['R'] = [rect(0, 0, S, CAP, tl=B, bl=B), rect(0, 36, 131, CAP, tl=B, tr=B, br=24).difference(rect(43, 48, 96, 92, 6, 6, 6, 6)),
              rpoly([(40, 48, s), (40 + DW, 48, s), (40 + DW + 48 * 1.15, 0, s), (40 + 48 * 1.15, 0, s)])]
    g['S'] = [rect(0, CAP - HT, 130, CAP, tl=B), rect(0, 47, S, CAP, tl=B), rect(0, 47, 130, 74, bl=s, tr=s),
              rect(130 - S, 0, 130, 74, br=B), rect(0, 0, 130, HT, bl=B, br=B)]
    g['T'] = [rect(0, CAP - 37, 146, CAP, tl=s, tr=B), rect(53, 0, 93, CAP, bl=B)]
    g['U'] = [rect(0, 0, S, CAP, tl=B, bl=B), rect(105, 0, 145, CAP, br=B), rect(0, 0, 145, BB, bl=B, br=B)]
    g['W'] = [rpoly([(0, CAP, B), (DW, CAP, s), (DW + (CAP - 4) * T * .62, 26, RC), (DW + (CAP) * T * .62 + 12, CAP, s),
                     (DW + CAP * T * .62 + 12 + DW, CAP, s), (DW * 2 + CAP * T * 1.24 + 12 - DW + 4, 26, RC),
                     (DW * 2 + CAP * T * 1.24 + 12, CAP, s), (DW * 3 + CAP * T * 1.24 + 12, CAP, s),
                     (DW * 1.5 + CAP * T * 1.24 + 12 + DW * .5 + 10, -10, 16), (DW * 1.5 + CAP * T * .62 + 6, 50, RC),
                     (DW * .5 + CAP * T * .62 - 10, -10, 16)]).intersection(rect(0, 0, 400, CAP))]
    Wx = 150
    g['X'] = [rpoly([(0, CAP, B), (DW, CAP, s), (Wx, 0, B), (Wx - DW, 0, s)]), rpoly([(Wx - DW, CAP, s), (Wx, CAP, s), (DW, 0, s), (0, 0, B)])]
    g['Y'] = [rpoly([(0, CAP, B), (DW, CAP, s), (W / 2, CAP - ci, RC), (W - DW, CAP, s), (W, CAP, s), (W / 2 + S / 2, 50, s), (W / 2 - S / 2, 50, s)]),
              rect(W / 2 - S / 2, 0, W / 2 + S / 2, 60, bl=B)]
    g['Z'] = [rect(0, CAP - 37, 135, CAP, tl=B), rect(0, 0, 135, BB, bl=B, br=B),
              rpoly([(135 - DW, CAP - 30, s), (135, CAP - 30, s), (DW, 30, s), (0, 30, s)])]
    return g


def build(parts, dts=()):
    g = unary_union(parts)
    g = g.buffer(RC, 32).buffer(-RC, 32)        # تدوير الالتقاء الداخلي
    return unary_union([g, *dts])
