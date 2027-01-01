"""ما كان مرسومًا خارج العائلة (45 رمزًا خطيًا في 12 ملفًا): صلب بقواعد build.py نفسها (زوايا R، فراغ GAP، خط W).

ما له أخت في العائلة يستعمل أخته. وهنا ما لا أخت له وحده.
التشغيل: python3 docs/brand/icons/unify.py --write ← unify.json، وجدول SOLID في apps/web/v35/icons.js
"""
import json
import re
import sys
from pathlib import Path
from shapely import affinity
from shapely.ops import unary_union
import build as B
import family as F
from build import R, r, GAP, W, rpoly, rect, circle, line, arcpts, mirror, d_of
from solid_app import bar, arrow_head, plus

HERE = Path(__file__).parent


def minus():
    return bar(3.6, 12.0, 20.4, 3.0)


def arrow_up():
    return unary_union([line([(12, 20.2), (12, 8.0)], 3.0), arrow_head((12, 2.8), -90, 8.0)])


def arrow_down():
    return affinity.scale(arrow_up(), 1, -1, origin=(12, 12))


def link():
    one = line([(10.4, 7.4), (12.6, 5.2)] + arcpts(15.6, 8.4, 4.4, -133, 47, 24)[1:] + [(16.4, 13.8)], 2.8)
    return unary_union([one, affinity.rotate(one, 180, origin=(12, 12)), line([(9.4, 14.6), (14.6, 9.4)], 2.4)])


def key():
    ring = circle(7.8, 16.2, 5.4).difference(circle(7.0, 17.0, 1.9))
    shaft = line([(11.2, 12.8), (19.6, 4.4)], 2.8)
    teeth = unary_union([line([(18.4, 5.6), (21.0, 8.2)], 2.6), line([(15.0, 9.0), (17.4, 11.4)], 2.6)])
    return unary_union([ring, shaft, teeth])


def external():
    box = rect(2.6, 5.4, 18.6, 21.4, R, r, R, R)
    arrow = unary_union([line([(10.6, 13.4), (18.2, 5.8)], 2.6), rpoly([(21.6, 2.4, 1.0), (21.6, 10.2, .7), (13.8, 2.4, .7)])])
    return unary_union([box.difference(arrow.buffer(GAP * .8)), arrow])


def unlock():
    body = rect(3.6, 10.6, 20.4, 21.6, R, R, R, R).difference(unary_union([circle(12, 15.2, 1.7), rect(11.1, 15.2, 12.9, 18.4, 0, 0, .9, .9)]))
    bow = line([(7.6, 10.6), (7.6, 7.2)] + arcpts(12, 7.2, 4.4, 180, 335, 24)[1:], 2.6)
    return unary_union([body, bow])


def device():
    return rect(5.4, 1.8, 18.6, 22.2, R, R, R, R).difference(rect(9.6, 17.6, 14.4, 19.4, .9, .9, .9, .9))


def shuffle():
    """«اختر لي»: خطان يتقاطعان، والثاني يمر تحت الأول بفراغ العائلة."""
    up = line([(2.8, 17.0), (6.0, 17.0)] + [(6.0 + 10.0 * t, 17.0 - 10.0 * (3 * t * t - 2 * t * t * t)) for t in (k / 20 for k in range(1, 21))] + [(17.4, 7.0)], 2.6)
    down = affinity.scale(up, 1, -1, origin=(12, 12))
    heads = unary_union([arrow_head((22.0, 7.0), 0, 5.4), arrow_head((22.0, 17.0), 0, 5.4)])
    return unary_union([up, down.difference(up.buffer(GAP * .8)), heads])


def backspace():
    """زر الحذف في لوحة الأرقام: لوح يشير يسارًا (المالك: «مله يسار لأنه المعروف»)."""
    body = rpoly([(8.4, 4.2, 2.6), (22.4, 4.2, R), (22.4, 19.8, R), (8.4, 19.8, 2.6), (1.2, 12.0, 1.6)])
    x = unary_union([line([(11.8, 9.0), (17.8, 15.0)], 2.3), line([(17.8, 9.0), (11.8, 15.0)], 2.3)])
    return body.difference(x)


def volume_low():
    body = rpoly([(2.6, 8.6, 1.2), (6.8, 8.6, .6), (12.0, 3.8, 1.2), (12.0, 20.2, 1.2), (6.8, 15.4, .6), (2.6, 15.4, 1.2)])
    return unary_union([body, line(arcpts(12.4, 12, 4.4, -50, 50, 16), 2.2)])


def announce():
    """للمجموعة كلها: مكبر صوت."""
    horn = rpoly([(2.6, 8.4, 2.0), (7.6, 8.4, .6), (17.4, 3.2, 1.6), (17.4, 19.6, 1.6), (7.6, 14.6, .6), (2.6, 14.6, 2.0)])
    grip = rpoly([(5.6, 14.6 + GAP, .5), (9.6, 14.6 + GAP * 1.2, .5), (10.8, 21.6, 1.2), (7.0, 21.6, 1.2)])
    return unary_union([horn, grip, line(arcpts(17.6, 11.4, 4.0, -46, 46, 16), 2.2)])


def room():
    """غرفة مشاهدة حية: شاشة ونقطة تعمل الآن."""
    dot = circle(19.0, 5.0, 2.9)
    screen = rect(2.4, 5.2, 21.6, 20.6, R, R, R, R).difference(dot.buffer(GAP * .8))
    play = rpoly([(9.6, 9.4, .7), (15.8, 13.1, .7), (9.6, 16.8, .7)])
    return unary_union([screen.difference(play.buffer(.15)), dot])


def message():
    return rpoly([(2.6, 3.4, R), (21.4, 3.4, R), (21.4, 16.8, R), (11.0, 16.8, .6), (6.0, 21.4, .6), (6.0, 16.8, .6), (2.6, 16.8, R)])


def full_exit():
    """خروج من ملء الشاشة: الزوايا نفسها مقلوبة إلى الداخل، فلا تشبه «ملء الشاشة»."""
    a, b = 8.6, 2.8
    corner = line([(b, a), (a, a), (a, b)], 2.4)
    side = unary_union([corner, affinity.scale(corner, -1, 1, origin=(12, 12))])
    return unary_union([side, affinity.scale(side, 1, -1, origin=(12, 12))])


def skip():
    one = rpoly([(2.8, 5.4, 1.2), (12.4, 12.0, 1.2), (2.8, 18.6, 1.2)])
    return unary_union([one, affinity.translate(one, 9.2, 0).difference(one.buffer(GAP * .5))])


def grip():
    return unary_union([bar(5.0, 8.8, 19.0, 2.8), bar(5.0, 15.2, 19.0, 2.8)])


def window_max():
    """تكبير نافذة ويندوز: إطار واحد بسمك خطوط العائلة."""
    return rect(3.6, 3.6, 20.4, 20.4, 4.6, 4.6, 4.6, 4.6).difference(rect(6.6, 6.6, 17.4, 17.4, 1.8, 1.8, 1.8, 1.8))


def window_restore():
    """استعادة حجمها: إطاران، الأمامي يقصّ ما خلفه بفراغ العائلة."""
    front = rect(2.8, 7.4, 16.6, 21.2, 4.2, 4.2, 4.2, 4.2)
    back = rect(8.0, 2.8, 21.2, 16.0, 4.2, 4.2, 4.2, 4.2).difference(rect(11.0, 5.8, 18.2, 13.0, 1.6, 1.6, 1.6, 1.6))
    return unary_union([front.difference(rect(5.8, 10.4, 13.6, 18.2, 1.6, 1.6, 1.6, 1.6)), back.difference(front.buffer(GAP))])


def file_():
    page = rpoly([(4.4, 2.0, R), (13.4, 2.0, .6), (19.6, 8.2, .6), (19.6, 22.0, R), (4.4, 22.0, R)])
    fold = rpoly([(13.4, 2.0, .2), (19.6, 8.2, .2), (13.4, 8.2, 1.0)])
    arrow = unary_union([line([(12, 11.4), (12, 15.0)], 2.2), arrow_head((12, 19.2), 90, 4.6)])
    return page.difference(fold.buffer(GAP * .5).difference(fold)).difference(arrow)


def repo():
    box = rect(2.6, 3.4, 21.4, 20.6, R, R, R, R)
    return box.difference(rect(1, 8.4, 23, 8.4 + GAP, 0, 0, 0, 0)).difference(bar(7.6, 15.2, 16.4, 2.2))


def keyboard():
    box = rect(1.8, 5.2, 22.2, 18.8, R, R, R, R)
    keys = [rect(x, 8.4, x + 2.0, 10.4, .6, .6, .6, .6) for x in (5.0, 9.0, 13.0, 17.0)]
    return box.difference(unary_union(keys + [bar(7.4, 14.6, 16.6, 2.2)]))


def spin():
    return line(arcpts(12, 12, 8.4, -80, 190, 48), 3.0)


# «ع» من خط الواجهة نفسه (Noto Sans Arabic 800) على مربع 100
AIN = [(36.0, 100.0), (22.1, 97.9), (11.4, 92.8), (3.7, 84.6), (0.3, 74.5), (0.3, 64.9), (2.9, 55.5), (7.8, 47.3), (13.8, 41.0), (7.7, 36.1), (4.3, 30.3), (2.9, 22.7), (3.8, 15.5), (6.4, 10.2), (11.5, 5.2), (18.3, 1.7), (24.7, 0.2), (32.9, 0.1), (41.3, 1.7), (38.9, 16.5), (29.8, 15.4), (23.0, 17.0), (20.5, 19.1), (19.4, 21.6), (19.3, 24.7), (20.4, 27.3), (23.1, 30.2), (27.5, 32.6), (37.8, 28.9), (47.9, 26.8), (51.6, 41.8), (34.0, 46.8), (28.1, 49.8), (22.7, 53.9), (19.0, 58.5), (16.8, 63.3), (16.1, 69.1), (17.1, 74.1), (19.7, 77.9), (23.3, 80.8), (33.5, 84.0), (47.4, 83.5), (62.1, 79.4), (66.8, 94.0), (51.6, 98.6), (36.0, 100.0)]


def translate_ar():
    """فقاعتان صلبتان: «A» الأصل، و«ع» العربي أمامها. كانت خطية وحدها بين إخوتها."""
    from shapely.geometry import Polygon
    back = rpoly([(1.6, 2.0, R), (13.6, 2.0, R), (13.6, 12.6, R), (8.0, 12.6, .5), (4.6, 15.8, .5), (4.6, 12.6, .5), (1.6, 12.6, R)])
    a = unary_union([line([(4.9, 10.2), (7.6, 4.6), (10.3, 10.2)], 1.7), line([(5.9, 8.6), (9.3, 8.6)], 1.5)])
    front = rpoly([(10.2, 8.4, R), (22.4, 8.4, R), (22.4, 19.0, R), (19.4, 19.0, .5), (19.4, 22.2, .5), (16.0, 19.0, .5), (10.2, 19.0, R)])
    k = .072
    ain = Polygon([(16.3 + (x - 33.4) * k, 13.7 + (y - 50) * k) for x, y in AIN])
    return unary_union([back.difference(a).difference(front.buffer(GAP * .8)), front.difference(ain)])


ICONS = {
    'translateAr': ('ترجمة إلى العربي', translate_ar),
    'minus': ('أقل', minus), 'arrowUp': ('لأعلى', arrow_up), 'arrowDown': ('لأسفل', arrow_down), 'link': ('رابط', link), 'key': ('مفتاح', key),
    'external': ('يفتح خارج التطبيق', external), 'pin': ('تثبيت', F.pin), 'unlock': ('مفتوح', unlock), 'device': ('هذا الجهاز', device), 'shuffle': ('اختر لي', shuffle), 'backspace': ('احذف رقمًا', backspace),
    'volumeLow': ('صوت منخفض', volume_low), 'announce': ('للمجموعة كلها', announce), 'room': ('غرفة حية', room), 'message': ('رسالة', message), 'skip': ('تخطَّ', skip), 'fullExit': ('خروج من ملء الشاشة', full_exit), 'pip': ('نافذة عائمة', B.pip),
    'grip': ('اسحب للترتيب', grip), 'windowMax': ('تكبير النافذة', window_max), 'windowRestore': ('استعادة حجم النافذة', window_restore), 'file': ('ملف', file_), 'repo': ('مستودع', repo), 'keyboard': ('لوحة المفاتيح', keyboard), 'spin': ('جارٍ', spin),
}

def slim(d, tol=.003):
    """المضلع نفسه بنقاط أقل: انحراف أقصاه 0.003 من شبكة 24، فلا يتغير بكسل واحد في الشاشة. الملف يُقرأ عند كل إقلاع."""
    from shapely.geometry import LinearRing
    out = []
    for ring in re.findall(r'M([^MZ]+)Z', d):
        pts = [tuple(map(float, p.split())) for p in ring.split('L')]  # والمضغوط من قبل يبقى كما هو (polygon)
        c = list(LinearRing(pts).simplify(tol).coords)[:-1]
        out.append(compact(c))
    return ''.join(out)


def num(v):
    s = f'{v / 100:.2f}'.rstrip('0').rstrip('.')
    return s.replace('0.', '.', 1) if s.startswith(('0.', '-0.')) else s


def compact(points):
    """النقاط نفسها بفروقها (l): الحجم نحو النصف والهندسة هي هي، لأن الحساب على أجزاء المئة صحيح."""
    ints = [(round(x * 100), round(y * 100)) for x, y in points]
    d = f'M{num(ints[0][0])} {num(ints[0][1])}l'
    for (a, b), (x, y) in zip(ints, ints[1:]):
        for v in (x - a, y - b):
            n = num(v)
            d += n if n[0] == '-' or d[-1] == 'l' else ' ' + n
    return d + 'z'


def polygon(d):
    return bool(re.fullmatch(r'(M[\d.\s-]+(L[\d.\s-]+)+Z)+', d))


if __name__ == '__main__':
    # جدول واحد في icons.js: ما اعتُمد (قائمة وشريط وتطبيق)، ثم رموز المشغّل المعتمدة، ثم ما وُحِّد هنا
    WEB = HERE.parents[2] / 'apps/web'
    icons = (WEB / 'v35/icons.js').read_text()
    table = json.loads(re.search(r'const SOLID = Object\.freeze\((\{.*?\})\);', icons, re.S).group(1))
    fresh = {k: d_of(fn().buffer(0)) for k, (_, fn) in ICONS.items()}
    table.update(fresh)
    table = {k: slim(v) if polygon(v) else v for k, v in table.items()}
    (HERE / 'unify.json').write_text(json.dumps({k: {'label': ICONS[k][0], 'd': table[k]} for k in ICONS}, ensure_ascii=False))
    if '--write' in sys.argv:
        body = '{\n' + ',\n'.join(f'  {json.dumps(k)}: {json.dumps(v)}' for k, v in table.items()) + '\n}'
        icons, n = re.subn(r'const SOLID = Object\.freeze\(\{.*?\}\);', lambda _: f'const SOLID = Object.freeze({body});', icons, flags=re.S)
        assert n == 1
        (WEB / 'v35/icons.js').write_text(icons)
    print('ok', len(table), len(icons))
