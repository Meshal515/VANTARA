"""ثلاثة اتجاهات لسهمي التقديم والرجوع (قيد المراجعة). الرجوع يسار والتقديم يمين، كشريط الوقت من اليسار لليمين.
التشغيل: python3 docs/brand/icons/seek.py"""
import json
from pathlib import Path
from shapely.ops import unary_union
from shapely import affinity
from build import rpoly, line, arcpts, circle, d_of
HERE = Path(__file__).parent


def mirror(g):
    return affinity.scale(g, -1, 1, origin=(12, 12))


# أ: حلقة مفتوحة من الأعلى، والرأس مثلث صلب بزوايا العائلة، والرقم في الداخل
def a_back():
    ring = line(arcpts(12, 12.8, 8.6, 235, 515, 56), 2.4)
    head = rpoly([(3.0, 5.4, .7), (9.8, 3.4, .7), (8.2, 10.2, .7)])
    return unary_union([ring, head])


# ب: تفسير رسمة المالك: ذيل أفقي من الأسفل ينعطف في حلقة، والرأس في آخرها يرجع للخلف
def b_back():
    tail = line([(20.4, 19.4), (11.0, 19.4)] + arcpts(11.0, 13.0, 6.4, 90, 270, 28)[1:] + [(15.6, 6.6)], 2.5)
    head = rpoly([(20.4, 6.6, .7), (14.6, 2.4, .7), (14.6, 10.8, .7)])
    return unary_union([tail, head])


# ج: سهمان مثلثان صلبان متتاليان، بلا رقم داخلهما
def c_back():
    t1 = rpoly([(3.0, 12.0, 1.1), (11.4, 5.6, 1.1), (11.4, 18.4, 1.1)])
    t2 = rpoly([(11.0, 12.0, 1.1), (19.4, 5.6, 1.1), (19.4, 18.4, 1.1)])
    return unary_union([t1, t2.difference(t1.buffer(1.4))])


out = {}
for k, fn in (('a', a_back), ('b', b_back), ('c', c_back)):
    g = fn()
    # الرجوع يشير لليسار (عكس عقارب الساعة)، والتقديم مرآته يشير لليمين
    back, fwd = (g, mirror(g)) if k != 'a' else (mirror(g), g)
    if k == 'b':
        back, fwd = mirror(g), g
    if k == 'c':
        back, fwd = mirror(g), g
    if k == 'b':
        back, fwd = fwd, back
    out[k] = {'back': d_of(fwd), 'fwd': d_of(back)}  # مُتحقَّق بصريًا: الرجوع يشير لليسار والتقديم لليمين
(HERE / 'seek.json').write_text(json.dumps(out))
print('ok')
