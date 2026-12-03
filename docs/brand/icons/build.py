"""عائلة أيقونات VANTARA: دفعة 03، مبنية على ثلاث أيقونات صممها المالك.

أيقونات المالك (الشبكة، الأصدقاء، المكتبة) هي المرجع، وقواعدها:
  1. Solid ممتلئ، وزوايا خارجية ناعمة كبيرة (R).
  2. الزاوية المواجهة للمركز أو لقطعة مجاورة صغيرة (r)، وحرف واحد قد يُقطع بميل (شطفة).
  3. القطع المتجاورة يفصلها فراغ ثابت (GAP)، وحوافها المتقابلة متوازية.
  4. الأجسام قوس Λ كحرف A في VANTARA، وأطرافها مقطوعة بميل.
  5. الطبقة الخلفية خط بعرض 2 بأطراف مدوّرة (المكتبة).
شبكة 24، y للأسفل. التشغيل: python3 docs/brand/icons/build.py
"""
import math
from pathlib import Path
from shapely.geometry import Polygon, Point, LineString, MultiPolygon
from shapely.ops import unary_union

HERE = Path(__file__).parent
R, r, GAP, W = 3.4, 0.9, 1.6, 2.0


def rpoly(pts, n=12):
    out = []
    m = len(pts)
    for i in range(m):
        ax, ay, _ = pts[i - 1]
        px, py, rad = pts[i]
        cx, cy, _ = pts[(i + 1) % m]
        ux, uy, vx, vy = ax - px, ay - py, cx - px, cy - py
        lu, lv = math.hypot(ux, uy), math.hypot(vx, vy)
        ux, uy, vx, vy = ux / lu, uy / lu, vx / lv, vy / lv
        phi = math.acos(max(-1, min(1, ux * vx + uy * vy)))
        if rad <= 0 or phi < 1e-3 or phi > math.pi - 1e-3:
            out.append((px, py))
            continue
        t = min(rad / math.tan(phi / 2), lu * .5, lv * .5)
        rad = t * math.tan(phi / 2)
        p1 = (px + ux * t, py + uy * t)
        p2 = (px + vx * t, py + vy * t)
        bx, by = ux + vx, uy + vy
        lb = math.hypot(bx, by)
        d = rad / math.sin(phi / 2)
        ox, oy = px + bx / lb * d, py + by / lb * d
        a1 = math.atan2(p1[1] - oy, p1[0] - ox)
        a2 = math.atan2(p2[1] - oy, p2[0] - ox)
        da = (a2 - a1 + math.pi) % (2 * math.pi) - math.pi
        out += [(ox + rad * math.cos(a1 + da * k / n), oy + rad * math.sin(a1 + da * k / n)) for k in range(n + 1)]
    return Polygon(out).buffer(0)


def rect(x0, y0, x1, y1, tl=R, tr=R, br=R, bl=R):
    return rpoly([(x0, y0, tl), (x1, y0, tr), (x1, y1, br), (x0, y1, bl)])


def circle(cx, cy, rad):
    return Point(cx, cy).buffer(rad, 64)


def line(pts, w=W):
    return LineString(pts).buffer(w / 2, 32, cap_style=1, join_style=1)


def arcpts(cx, cy, rad, a0, a1, n=24):
    return [(cx + rad * math.cos(math.radians(a0 + (a1 - a0) * k / n)), cy + rad * math.sin(math.radians(a0 + (a1 - a0) * k / n))) for k in range(n + 1)]


def mirror(g):
    from shapely import affinity
    return affinity.scale(g, -1, 1, origin=(12, 12))


# ═══ أيقونات المالك (إعادة رسم نظيفة) ═══
def grid():
    a, b, c, d = 2.6, 11.2, 12.8, 21.4
    k = 2.6                                     # الشطفة
    tl = rpoly([(a, a, R), (b, a, R), (b, b - k, .6), (b - k, b, .6), (a, b, R)])
    return unary_union([tl, rect(c, a, d, b, bl=r), rect(a, c, b, d, tr=r), rect(c, c, d, d, tl=r)])


def friends():
    mid = rpoly([(5.8, 21.2, 1.0), (9.4, 11.6, 3.2), (14.6, 11.6, 3.2), (18.2, 21.2, 1.0), (15.1, 21.2, .5), (12, 15.6, 2.2), (8.9, 21.2, .5)])
    left = rpoly([(1.3, 19.6, 1.1), (2.6, 12.9, 2.4), (7.1, 12.9, 1.0), (4.55, 19.6, .5)])
    return unary_union([mid, left, mirror(left), circle(12, 6.1, 3.6), circle(5.1, 8.4, 2.6), circle(18.9, 8.4, 2.6)])


def library():
    back = line([(15.4, 4.4), (8.8, 4.4)] + arcpts(8.8, 8.0, 3.6, 270, 180)[1:] + [(5.2, 16.6)] + arcpts(8.8, 16.6, 3.6, 180, 90)[1:] + [(18.6, 20.2)])
    front = rect(7.4, 6.6, 20.4, 18.2, 2.6, 2.6, 2.6, 2.6)
    strip = Polygon([(12.6, 5.0), (16.4, 5.0), (16.4, 12.6), (14.5, 11.1), (12.6, 12.6)])
    cut = strip.buffer(.9, join_style=2)
    return unary_union([back, front.difference(cut), strip.intersection(front)])


# ═══ الدفعة الجديدة بقواعد المالك ═══
def user():
    body = rpoly([(4.6, 21.2, 1.0), (8.8, 12.6, 3.6), (15.2, 12.6, 3.6), (19.4, 21.2, 1.0), (15.9, 21.2, .5), (12, 16.8, 2.4), (8.1, 21.2, .5)])
    return unary_union([body, circle(12, 6.6, 4.0)])


def anime():
    screen = rect(2.6, 7.4, 21.4, 20.4, R, R, R, r)
    ant = line([(8.2, 2.8), (12, 5.6), (15.8, 2.8)], 1.9)
    play = rpoly([(10, 10.4, .7), (15.6, 13.9, .7), (10, 17.4, .7)])
    return unary_union([screen.difference(play.buffer(.15)), ant])


def manga():
    left = rpoly([(2.6, 4.8, R), (11.2, 6.6, r), (11.2, 20.6, r), (2.6, 18.8, R)])
    return unary_union([left, mirror(left)])


def cinema():
    body = rect(2.6, 10.4, 21.4, 20.8, r, r, R, R)
    bar = rect(2.6, 4.2, 21.4, 8.8, R, r, r, r)
    k = 2.2
    stripes = unary_union([Polygon([(x, 4.2), (x + k, 4.2), (x + k - 4.6 * math.tan(math.radians(32.5)), 8.8), (x - 4.6 * math.tan(math.radians(32.5)), 8.8)]) for x in (9.2, 14.6, 20.0)])
    return unary_union([body, bar.difference(stripes)])


def download():
    tray = rect(3.2, 18.0, 20.8, 21.2, 1.6, 1.6, 1.6, 1.6)
    arrow = rpoly([(12, 15.6, 1.2), (5.6, 9.2, 1.0), (9.6, 9.2, .4), (9.6, 2.8, 1.4), (14.4, 2.8, 1.4), (14.4, 9.2, .4), (18.4, 9.2, 1.0)])
    return unary_union([tray, arrow])


def bookmark():
    return rpoly([(5.4, 2.6, R), (18.6, 2.6, R), (18.6, 21.2, .8), (12, 16.0, 1.0), (5.4, 21.2, .8)])


def sliders():
    k1 = rect(14.2, 3.4, 20.8, 11.4, R * .8, R * .8, R * .8, r)
    k2 = rect(3.2, 12.6, 9.8, 20.6, R * .8, r, R * .8, R * .8)
    t1 = line([(4.2, 7.4), (14.2 - GAP - 1, 7.4)])
    t2 = line([(9.8 + GAP + 1, 16.6), (19.8, 16.6)])
    return unary_union([k1, k2, t1, t2])


def clock():
    hands = line([(12, 7.2), (12, 12.2), (15.6, 14.4)], 2.1)
    return circle(12, 12, 9.4).difference(hands)


def history():
    ring = line(arcpts(12, 12, 8.4, 200, 520, 48), W)
    head = rpoly([(1.6, 9.2, .5), (7.4, 9.0, .5), (4.2, 13.6, .5)])
    hands = line([(12, 7.8), (12, 12.4), (15, 14.2)], 2.0)
    return unary_union([ring, head, hands])


def chart():
    return unary_union([rect(2.8, 13.2, 8.0, 21.2, 2.2, r, 1.6, 1.6), rect(9.4, 8.2, 14.6, 21.2, 2.2, r, 1.6, 1.6),
                        rect(16.0, 2.8, 21.2, 21.2, 2.2, r, 1.6, 1.6)])


def spark():
    c = 12
    return rpoly([(c, 2.2, 1.0), (c + 2.3, c - 2.3, 2.6), (21.8, c, 1.0), (c + 2.3, c + 2.3, 2.6),
                  (c, 21.8, 1.0), (c - 2.3, c + 2.3, 2.6), (2.2, c, 1.0), (c - 2.3, c - 2.3, 2.6)])


def addons():
    a, b, c2, d = 2.6, 11.2, 12.8, 21.4
    k = 2.6
    piece = rpoly([(c2 + 1.2, a - .4, R), (d + .4, a - .4, R), (d + .4, b - 1.6, R), (c2 + 1.2 + k, b - 1.6, .6), (c2 + 1.2, b - 1.6 - k, .6)])
    return unary_union([rect(a, a, b, b, br=r), rect(a, c2, b, d, tr=r), rect(c2, c2, d, d, tl=r), piece])


# ═══ دفعة 04: أيقونات الإعدادات ═══
def lock():
    body = rect(4.2, 10.6, 19.8, 21.4, R, R, R, R)
    leg = 10.6 - GAP
    shackle = line([(7.6, leg)] + arcpts(12, 7.2, 4.4, 180, 360)[1:-1] + [(16.4, leg)], 2.2)
    hole = unary_union([circle(12, 15.2, 1.7), rect(11.1, 15.2, 12.9, 18.4, .6, .6, .6, .6)])
    return unary_union([body.difference(hole), shackle])


def palette():
    blob = circle(12, 12, 9.6)
    thumb = circle(16.2, 16.6, 2.6)
    dots = unary_union([circle(7.4, 11.4, 1.55), circle(9.6, 7.2, 1.55), circle(14.4, 7.2, 1.55)])
    return blob.difference(thumb).difference(dots)


def sync():
    a1 = line(arcpts(12, 12, 8.0, 205, 330, 32), W)
    a2 = line(arcpts(12, 12, 8.0, 25, 150, 32), W)
    h1 = rpoly([(21.4, 6.2, .5), (21.0, 12.2, .5), (15.6, 9.6, .5)])
    h2 = rpoly([(2.6, 17.8, .5), (3.0, 11.8, .5), (8.4, 14.4, .5)])
    return unary_union([a1, a2, h1, h2])


def info():
    slot = rect(10.8, 10.4, 13.2, 17.4, 1.2, 1.2, 1.2, 1.2)
    return circle(12, 12, 9.6).difference(slot).difference(circle(12, 7.4, 1.5))


def shield():
    return rpoly([(12, 2.2, 1.2), (20.2, 5.2, R), (20.2, 11.4, 4.0), (12, 21.8, 2.0), (3.8, 11.4, 4.0), (3.8, 5.2, R)])



def trash():
    lid = rect(3.4, 4.8, 20.6, 7.6, 1.4, 1.4, 1.4, 1.4)
    handle = rect(9.2, 2.0, 14.8, 4.8 - .01, 1.2, 1.2, 0, 0)
    body = rpoly([(5.0, 9.2, r), (19.0, 9.2, r), (17.8, 21.6, 2.6), (6.2, 21.6, 2.6)])
    return unary_union([lid, handle, body])


def check():
    mark = line([(7.6, 12.4), (10.8, 15.6), (16.6, 9.0)], 2.4)
    return circle(12, 12, 9.6).difference(mark)



def playtri():
    """زر التشغيل: مثلث صلب بزوايا ناعمة كبيرة (R) على قاعدة العائلة، مركزه البصري مزاح قليلًا."""
    return rpoly([(6.2, 3.4, 2.6), (21.0, 12.0, 2.6), (6.2, 20.6, 2.6)])



# ═══ دفعة 05: المشغّل والقارئ ═══
def pause():
    return unary_union([rect(5.2, 3.6, 10.2, 20.4, 2.2, 2.2, 2.2, 2.2), rect(13.8, 3.6, 18.8, 20.4, 2.2, 2.2, 2.2, 2.2)])


def _seek():
    ring = line(arcpts(12, 12.6, 8.2, 220, 500, 48), 2.3)
    head = rpoly([(2.2, 6.8, .5), (8.6, 4.4, .5), (7.4, 11.2, .5)])
    return unary_union([ring, head])


def seekback():
    # بالعربي (قرار المالك): الرجوع رأس سهمه يشير لليمين، والتقديم لليسار، كما يتجه الشريط من اليمين
    return mirror(_seek())


def seekfwd():
    return _seek()


def volume():
    body = rpoly([(2.6, 8.6, 1.2), (6.8, 8.6, .6), (12.0, 3.8, 1.2), (12.0, 20.2, 1.2), (6.8, 15.4, .6), (2.6, 15.4, 1.2)])
    w1 = line(arcpts(12.4, 12, 4.4, -50, 50, 16), 2.2)
    w2 = line(arcpts(12.4, 12, 8.4, -52, 52, 24), 2.2)
    return unary_union([body, w1, w2])


def camera():
    body = rpoly([(2.4, 7.4, R), (7.6, 7.4, .8), (9.2, 4.0, 1.0), (14.8, 4.0, 1.0), (16.4, 7.4, .8), (21.6, 7.4, R), (21.6, 20.0, R), (2.4, 20.0, R)])
    return body.difference(circle(12, 13.4, 4.2)).union(circle(12, 13.4, 2.2))


def audio():
    bars = [(4.0, 9.4, 14.6), (8.4, 5.6, 18.4), (12.8, 2.8, 21.2), (17.2, 7.0, 17.0)]
    return unary_union([rect(x, a, x + 2.8, b, 1.4, 1.4, 1.4, 1.4) for x, a, b in bars] + [rect(19.8, 10.2, 22.0, 13.8, 1.1, 1.1, 1.1, 1.1)])


def speed():
    dial = line(arcpts(12, 14.2, 8.6, 160, 380, 40), 2.4)
    needle = rpoly([(11.0, 15.4, 1.0), (16.8, 8.6, .4), (13.2, 16.6, 1.0)])
    return unary_union([dial, needle, circle(12, 15.0, 2.0)])


def more():
    return unary_union([circle(12, 4.6, 2.3), circle(12, 12, 2.3), circle(12, 19.4, 2.3)])


def cc():
    box = rect(2.4, 4.4, 21.6, 19.6, R, R, R, R)
    cuts = unary_union([rect(5.8, 10.6, 11.0, 12.6, 1, 1, 1, 1), rect(13.0, 10.6, 18.2, 12.6, 1, 1, 1, 1), rect(5.8, 14.6, 14.2, 16.6, 1, 1, 1, 1),
                        rect(16.2, 14.6, 18.2, 16.6, 1, 1, 1, 1)])
    return box.difference(cuts)


def server():
    a = rect(2.6, 3.4, 21.4, 10.6, 2.6, 2.6, 2.6, 2.6)
    b = rect(2.6, 12.2, 21.4, 19.4, 2.6, 2.6, 2.6, 2.6)
    dots = unary_union([circle(6.6, 7.0, 1.3), circle(6.6, 15.8, 1.3)])
    return unary_union([a, b]).difference(dots).union(line([(9.4, 22.0), (14.6, 22.0)], 1.8))


def episodes():
    front = rect(2.6, 7.2, 18.2, 21.0, R, R, R, R)
    back = line([(6.0, 3.6), (18.4, 3.6)] + arcpts(18.4, 6.8, 3.2, 270, 360)[1:] + [(21.6, 16.4)], 2.0)
    tri = rpoly([(8.2, 10.6, .6), (13.8, 14.1, .6), (8.2, 17.6, .6)])
    return unary_union([front.difference(tri.buffer(.15)), back])


def fit():
    k = 6.2
    corners = [[(3, 3 + k), (3, 3), (3 + k, 3)], [(21 - k, 3), (21, 3), (21, 3 + k)], [(21, 21 - k), (21, 21), (21 - k, 21)], [(3 + k, 21), (3, 21), (3, 21 - k)]]
    return unary_union([line(c, 2.4) for c in corners])


def pip():
    frame = line([(9, 19.6), (4.6, 19.6)] + arcpts(4.6, 17.0, 2.6, 90, 180)[1:] + [(2, 7)] + arcpts(4.6, 7.0, 2.6, 180, 270)[1:] + [(19.4, 4.4)] + arcpts(19.4, 7.0, 2.6, 270, 360)[1:] + [(22, 10)], 2.0)
    return unary_union([frame, rect(12.4, 13.2, 22.0, 20.6, 2.2, 2.2, 2.2, 2.2)])


def nexttrack():
    tri = rpoly([(3.6, 4.2, 1.8), (15.6, 12.0, 1.8), (3.6, 19.8, 1.8)])
    return unary_union([tri, rect(17.2, 4.2, 20.6, 19.8, 1.7, 1.7, 1.7, 1.7)])


def pages():
    a = rect(2.8, 3.2, 12.4, 20.8, R, r, r, R)
    b = rect(14.0, 3.2, 21.2, 20.8, r * 0 + .9, R, R, .9)
    return unary_union([a, b])


ICONS = {
    'grid': ('الأقسام', grid, 'owner'), 'friends': ('الأصدقاء', friends, 'owner'), 'library': ('المكتبة', library, 'owner'),
    'user': ('الحساب', user, 'new'), 'anime': ('الأنمي', anime, 'new'), 'manga': ('المانجا', manga, 'new'),
    'cinema': ('السينما', cinema, 'new'), 'download': ('تنزيل', download, 'new'), 'bookmark': ('حفظ', bookmark, 'new'),
    'sliders': ('الإعدادات', sliders, 'new'),
    'clock': ('لاحقًا', clock, 'new'), 'history': ('السجل', history, 'new'), 'chart': ('الإحصائيات', chart, 'new'),
    'spark': ('التوصيات', spark, 'new'), 'addons': ('الإضافات', addons, 'new'),
    'lock': ('الخصوصية', lock, 'b04'), 'palette': ('المظهر', palette, 'b04'), 'sync': ('المزامنة', sync, 'b04'),
    'info': ('عن التطبيق', info, 'b04'), 'shield': ('الأمان', shield, 'b04'),
    'trash': ('حذف', trash, 'b04'), 'playtri': ('تشغيل', playtri, 'b04'),
    'pause': ('إيقاف مؤقت', pause, 'b05'), 'seekback': ('رجوع 10', seekback, 'b05'), 'seekfwd': ('تقديم 10', seekfwd, 'b05'),
    'cc': ('الترجمة', cc, 'b05'), 'server': ('السيرفر', server, 'b05'), 'episodes': ('الحلقات', episodes, 'b05'), 'fit': ('ملء الشاشة', fit, 'b05'),
    'pip': ('نافذة صغيرة', pip, 'b05'), 'nexttrack': ('التالية', nexttrack, 'b05'), 'pages': ('طريقة القراءة', pages, 'b05'),
    'camera': ('قصّ مقطع', camera, 'b05'), 'audio': ('الصوت', audio, 'b05'), 'speed': ('السرعة', speed, 'b05'), 'more': ('المزيد', more, 'b05'), 'volume': ('الصوت', volume, 'b05'), 'check': ('تم', check, 'b04'),
}


def d_of(g):
    polys = g.geoms if isinstance(g, MultiPolygon) else [g]
    out = []
    for p in polys:
        for ring in [p.exterior, *p.interiors]:
            c = list(ring.coords)[:-1]
            out.append('M' + 'L'.join(f'{x:.2f} {y:.2f}' for x, y in c) + 'Z')
    return ''.join(out)


if __name__ == '__main__':
    out = HERE / 'svg'
    out.mkdir(exist_ok=True)
    paths = {}
    for k, (label, fn, kind) in ICONS.items():
        d = d_of(fn())
        paths[k] = d
        (out / f'{k}.svg').write_text(f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="currentColor"><path fill-rule="evenodd" d="{d}"/></svg>\n')
    import json
    (HERE / 'paths.json').write_text(json.dumps({k: {'d': paths[k], 'label': v[0], 'kind': v[2]} for k, v in ICONS.items()}, ensure_ascii=False))
    print('ok', len(paths))
