"""عائلة أيقونات VANTARA الكاملة، مجموعة مجموعة (قيد المراجعة). القائمة في CATALOG.ar.md.

- أيقونتا المالك (الأقسام والمكتبة) مأخوذتان بالتتبع الدقيق من صورتيه (owner-traced.json)، لا برسم تقريبي.
- كل أيقونة: صلبة (المختار) وخطية (غير المختار). الخطية تُشتق آليًا من الصلبة بحافة ثابتة سمكها STROKE،
  فتبقى الأوزان متساوية في العائلة كلها.
التشغيل: python3 docs/brand/icons/family.py
"""
import json
import math
from pathlib import Path
from shapely.geometry import Polygon, MultiPolygon
from shapely.ops import unary_union
from shapely import affinity
from build import rpoly, rect, circle, line, arcpts, R, r, GAP, d_of

HERE = Path(__file__).parent
STROKE = 1.7
OWNER = json.loads((HERE / 'owner-traced.json').read_text())


def outline(g):
    inner = g.buffer(-STROKE, join_style=1)
    return g.difference(inner) if not inner.is_empty else g


def chevron(rot):
    """رأس سهم: خط سميك بطرفين مدوّرين، يشير لليسار ثم يُدار."""
    g = line([(14.6, 5.0), (8.4, 12.0), (14.6, 19.0)], 2.8)
    return affinity.rotate(g, rot, origin=(12, 12))


# ═══ المجموعة 1: التنقّل والهيكل ═══
def home():
    body = rpoly([(12, 2.6, 1.4), (21.2, 10.0, 2.4), (21.2, 21.0, R), (2.8, 21.0, R), (2.8, 10.0, 2.4)])
    door = rpoly([(9.4, 21.4, 0), (9.4, 15.6, 2.6), (14.6, 15.6, 2.6), (14.6, 21.4, 0)])
    return body.difference(door)


def search():
    ring = circle(10.4, 10.4, 7.6).difference(circle(10.4, 10.4, 4.9))
    handle = line([(16.6, 16.6), (20.4, 20.4)], 3.4)
    return unary_union([ring, handle.difference(circle(10.4, 10.4, 7.6 + GAP))])


def discover():
    disc = circle(12, 12, 9.6)
    needle = rpoly([(16.6, 7.4, .6), (13.6, 13.6, .4), (7.4, 16.6, .6), (10.4, 10.4, .4)])
    half = Polygon([(16.6, 7.4), (13.6, 13.6), (10.4, 10.4)])
    return disc.difference(needle.buffer(.9)).union(needle.difference(half.buffer(.01)))


def sidebar():
    # الشريط في جهة اليمين (واجهة عربية)
    panel = rect(2.6, 3.6, 13.4, 20.4, R, r, r, R)
    strip = rect(13.4 + GAP, 3.6, 21.4, 20.4, r, R, R, r)
    return unary_union([panel, strip])


def back():
    return chevron(180)      # يشير يمينًا


def forward():
    return chevron(0)        # يشير يسارًا


def expand():
    return chevron(-90)      # يشير لأسفل


def close():
    return unary_union([line([(5.6, 5.6), (18.4, 18.4)], 2.8), line([(18.4, 5.6), (5.6, 18.4)], 2.8)])


def more():
    return unary_union([circle(12, 4.8, 2.4), circle(12, 12, 2.4), circle(12, 19.2, 2.4)])


def apps():
    """الإضافات: قطعة تركيب (بازل) بهندسة العائلة: جسم بزوايا R، ولسان دائري يمينًا، وتجويف في الأعلى."""
    body = rect(3.0, 5.6, 17.4, 21.0, R, R, R, R)
    knob = circle(19.0, 13.3, 3.1)
    notch = circle(10.2, 5.6, 3.1)
    neck = rect(16.0, 11.6, 19.0, 15.0, 0, 0, 0, 0)
    return unary_union([body, knob, neck]).difference(notch)


def pin():
    """تثبيت الإضافة: دبوس مائل بجسم عريض، وإبرة مفصولة بفراغ العائلة."""
    head = rpoly([(7.6, 2.2, 2.0), (16.4, 2.2, 2.0), (15.0, 9.4, .8), (19.4, 14.2, 1.6), (4.6, 14.2, 1.6), (9.0, 9.4, .8)])
    needle = line([(12, 14.2 + GAP), (12, 22.0)], 2.6)
    return affinity.rotate(unary_union([head, needle]), -38, origin=(12, 12.4))


def profile():
    body = rpoly([(4.6, 21.2, 1.0), (8.8, 12.6, 3.6), (15.2, 12.6, 3.6), (19.4, 21.2, 1.0), (15.9, 21.2, .5), (12, 16.8, 2.4), (8.1, 21.2, .5)])
    return unary_union([body, circle(12, 6.6, 4.0)])


GROUPS = {
    'nav': ('التنقّل والهيكل', [
        ('home', 'الرئيسية', home), ('sections', 'الأقسام', None), ('library', 'مكتبتي', None), ('search', 'البحث', search),
        ('discover', 'اكتشف', discover), ('sidebar', 'الشريط الجانبي', sidebar), ('back', 'رجوع', back), ('forward', 'ادخل', forward),
        ('expand', 'توسيع', expand), ('close', 'إغلاق', close), ('more', 'المزيد', more), ('apps', 'الإضافات', apps),
        ('pin', 'تثبيت الإضافة', pin), ('profile', 'حسابي', profile),
    ]),
}


def owner_path(k):
    return OWNER['grid' if k == 'sections' else 'library']


def owner_shape(k):
    """مسار المالك المتتبَّع ← مضلع shapely بقاعدة evenodd، لاشتقاق الحالة الخطية بالسمك نفسه."""
    from svgpathtools import parse_path
    g = None
    for sub in parse_path(owner_path(k)).continuous_subpaths():
        pts = [sub.point(t / 400) for t in range(401)]
        ring = Polygon([(z.real, z.imag) for z in pts]).buffer(0)
        g = ring if g is None else g.symmetric_difference(ring)
    return g


def build_group(gid):
    title, items = GROUPS[gid]
    res = []
    for k, label, fn in items:
        if fn is None:
            res.append({'key': k, 'label': label, 'solid': owner_path(k), 'outline': d_of(outline(owner_shape(k))), 'owner': True})
            continue
        g = fn()
        res.append({'key': k, 'label': label, 'solid': d_of(g), 'outline': d_of(outline(g)), 'owner': False})
    return title, res


if __name__ == '__main__':
    data = {gid: dict(zip(('title', 'icons'), build_group(gid))) for gid in GROUPS}
    (HERE / 'family.json').write_text(json.dumps(data, ensure_ascii=False))
    print({g: len(v['icons']) for g, v in data.items()})
