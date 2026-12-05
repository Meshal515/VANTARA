"""أيقونات التطبيق الخطية القديمة بنسخة صلبة من عائلة VANTARA (قيد المراجعة، لا تُنقل للتطبيق قبل اعتماد المالك).

لا تمس ما اعتمده المالك (الرئيسية، مكتبتي، اكتشف، التحميلات، الأصدقاء، الموجز، المفضلة، آخر المشاهدات، البحث،
وأيقونات الشريط الجانبي). كل أيقونة هنا: الاسم في icons.js ← شكل صلب بقواعد build.py (زوايا R، فراغ GAP، خط W).
ما رُسم من قبل (القفل، المعلومات، الحذف، الكاميرا…) يُستعمل كما هو.
التشغيل: python3 docs/brand/icons/solid_app.py ← solid-app.json و review-solid.html
"""
import json
import math
from pathlib import Path
from shapely import affinity
from shapely.geometry import Polygon
from shapely.ops import unary_union
import build as B
from build import R, r, GAP, W, rpoly, rect, circle, line, arcpts, mirror, d_of
import family as F

HERE = Path(__file__).parent


def bar(x0, y, x1, h=2.8):
    return rect(x0, y - h / 2, x1, y + h / 2, h / 2, h / 2, h / 2, h / 2)


def arrow_head(tip, direction, size=5.2):
    """رأس سهم مثلث بزوايا ناعمة؛ direction بالدرجات (0 يمين، 90 أسفل)."""
    a = math.radians(direction)
    tx, ty = tip
    bx, by = tx - math.cos(a) * size, ty - math.sin(a) * size
    px, py = -math.sin(a) * size * .62, math.cos(a) * size * .62
    return rpoly([(tx, ty, .6), (bx + px, by + py, .6), (bx - px, by - py, .6)])


# ═══ التنقّل ═══
def menu():
    return unary_union([bar(3.4, 6.2, 20.6), bar(3.4, 12.0, 20.6), bar(9.4, 17.8, 20.6)])


def chevron():
    return F.forward()


def chevron_down():
    return F.expand()


# ═══ الإشعارات والتواصل ═══
def bell():
    body = rpoly([(12, 2.4, 5.6), (18.6, 9.2, 4.0), (18.8, 15.4, 1.6), (20.8, 17.6, 1.0), (3.2, 17.6, 1.0), (5.2, 15.4, 1.6), (5.4, 9.2, 4.0)])
    clap = rect(9.2, 17.6 + GAP, 14.8, 21.8, .8, .8, 2.8, 2.8)
    return unary_union([body, clap])


def mic():
    cap = rect(8.2, 2.4, 15.8, 14.2, 3.8, 3.8, 3.8, 3.8)
    arc = line(arcpts(12, 10.6, 7.0, 20, 160, 32), 2.2)
    stem = line([(12, 17.6 + GAP * .4), (12, 21.6)], 2.4)
    return unary_union([cap, arc, stem])


def reply():
    path = line([(19.8, 19.4)] + arcpts(12.8, 12.4, 7.0, 0, -90, 20)[1:] + [(8.6, 5.4)], 2.6)
    return mirror(unary_union([path, arrow_head((3.4, 5.4), 180, 6.0)]))


def send():
    plane = rpoly([(2.6, 3.6, 1.0), (21.6, 12.0, 1.2), (2.6, 20.4, 1.0), (5.4, 12.0, .4)])
    cut = line([(5.4, 12.0), (12.6, 12.0)], GAP)
    return plane.difference(cut)


def share():
    dots = unary_union([circle(17.8, 5.2, 3.1), circle(6.2, 12.0, 3.1), circle(17.8, 18.8, 3.1)])
    links = unary_union([line([(6.2, 12.0), (17.8, 5.2)], 2.2), line([(6.2, 12.0), (17.8, 18.8)], 2.2)])
    return unary_union([dots, links.difference(dots.buffer(GAP * .6))])


def switch_user():
    top = unary_union([line([(19.8, 7.6), (7.8, 7.6)], 2.6), arrow_head((3.2, 7.6), 180, 5.6)])
    bot = unary_union([line([(4.2, 16.4), (16.2, 16.4)], 2.6), arrow_head((20.8, 16.4), 0, 5.6)])
    return unary_union([top, bot])


def logout():
    door = rect(2.8, 2.8, 12.4, 21.2, R, r, r, R)
    arrow = unary_union([line([(10.0, 12.0), (17.4, 12.0)], 2.6), arrow_head((21.8, 12.0), 0, 5.4)])
    return unary_union([door.difference(arrow.buffer(GAP)), arrow])


# ═══ الحالة والتقدير ═══
def activity():
    return line([(2.6, 12.6), (6.8, 12.6), (9.4, 4.6), (14.6, 19.4), (17.2, 11.4), (21.4, 11.4)], 2.6)


def bolt():
    return rpoly([(13.6, 2.2, .8), (4.6, 13.8, .8), (11.0, 13.8, .4), (9.6, 21.8, .8), (19.4, 9.6, .8), (12.8, 9.6, .4)])


def magnet():
    u = line([(5.6, 3.2), (5.6, 12.4)] + arcpts(12, 12.4, 6.4, 180, 0, 32)[1:] + [(18.4, 3.2)], 4.2)
    tips = unary_union([rect(3.0, 2.0, 8.2, 6.2, 1.0, 1.0, 0, 0), rect(15.8, 2.0, 21.0, 6.2, 1.0, 1.0, 0, 0)])
    return u.difference(rect(2.0, 6.2, 22.0, 6.2 + GAP, 0, 0, 0, 0)).union(tips)


def flame():
    outer = rpoly([(12, 1.8, 1.0), (18.6, 9.4, 4.0), (19.4, 14.6, 6.0), (12, 22.0, 6.0), (4.6, 14.6, 6.0), (6.0, 9.0, 2.4), (8.8, 11.2, .6)])
    inner = rpoly([(12.4, 11.4, .8), (15.4, 15.6, 2.4), (12, 19.2, 2.4), (8.8, 16.0, 2.0)])
    return outer.difference(inner)


def star():
    pts = []
    for k in range(10):
        a = math.radians(-90 + k * 36)
        rad = 10.2 if k % 2 == 0 else 4.6
        pts.append((12 + rad * math.cos(a), 12.6 + rad * math.sin(a), 1.2 if k % 2 == 0 else .4))
    return rpoly(pts)


def heart_line():
    return None


def hourglass():
    top = rpoly([(4.6, 2.4, 1.2), (19.4, 2.4, 1.2), (19.4, 4.4, .4), (13.2, 11.0, 1.0), (10.8, 11.0, 1.0), (4.6, 4.4, .4)])
    bot = affinity.scale(top, 1, -1, origin=(12, 12))
    return unary_union([top, bot])


def calendar():
    body = rect(2.8, 6.2, 21.2, 21.2, R, R, R, R)
    head = rect(2.8, 6.2, 21.2, 10.4, R, R, 0, 0)
    rings = unary_union([line([(8.0, 2.4), (8.0, 6.8)], 2.4), line([(16.0, 2.4), (16.0, 6.8)], 2.4)])
    days = unary_union([rect(6.4, 13.4, 9.6, 16.6, .9, .9, .9, .9), rect(10.4, 13.4, 13.6, 16.6, .9, .9, .9, .9)])
    return unary_union([body.difference(rect(1, 10.4, 23, 10.4 + GAP, 0, 0, 0, 0)).difference(days), rings.difference(head.buffer(-0.01).difference(rect(1, 6.2, 23, 10.4, 0, 0, 0, 0)))])


def alert():
    tri = rpoly([(12, 2.6, 2.4), (22.0, 20.4, 2.4), (2.0, 20.4, 2.4)])
    mark = unary_union([rect(10.8, 8.4, 13.2, 14.6, 1.2, 1.2, 1.2, 1.2), circle(12, 17.2, 1.4)])
    return tri.difference(mark)


def offline():
    cloud = unary_union([circle(8.4, 13.6, 5.0), circle(14.6, 10.8, 6.2), rect(3.4, 13.6, 21.0, 19.6, 0, 0, R, R)])
    slash = line([(3.4, 3.4), (20.6, 20.6)], 2.4)
    return unary_union([cloud.difference(slash.buffer(GAP)), slash])


# ═══ الأفعال ═══
def plus():
    return unary_union([bar(3.6, 12.0, 20.4, 3.0), affinity.rotate(bar(3.6, 12.0, 20.4, 3.0), 90, origin=(12, 12))])


def tick():
    return line([(4.4, 12.6), (9.6, 17.8), (19.6, 6.6)], 3.0)


def copy():
    front = rect(8.4, 8.4, 21.2, 21.2, R, R, R, R)
    back = line([(3.4, 15.0), (3.4, 6.0)] + arcpts(6.0, 6.0, 2.6, 180, 270)[1:] + [(15.0, 3.4)], W)
    return unary_union([front, back])


def edit():
    body = rpoly([(15.6, 2.8, 1.2), (21.2, 8.4, 1.2), (9.6, 20.0, .4), (4.0, 14.4, .4)])
    tip = rpoly([(3.2, 16.0, .4), (8.0, 20.8, .4), (2.4, 21.6, .6)])
    cap = line([(13.0, 5.4), (18.6, 11.0)], GAP)
    return unary_union([body.difference(cap), tip])


def filter_():
    return rpoly([(2.6, 3.6, 1.6), (21.4, 3.6, 1.6), (14.2, 12.6, 1.0), (14.2, 19.6, 1.2), (9.8, 21.6, 1.2), (9.8, 12.6, 1.0)])


def sort():
    return unary_union([bar(3.4, 6.2, 20.6), bar(3.4, 12.0, 15.4), bar(3.4, 17.8, 10.2)])


def downloaded():
    mark = line([(6.4, 9.0), (10.4, 13.0), (17.8, 5.0)], 3.0)
    tray = rect(3.2, 18.0, 20.8, 21.2, 1.6, 1.6, 1.6, 1.6)
    return unary_union([mark, tray])


def upload():
    head = arrow_head((12, 2.6), -90, 7.0)
    stem = rect(9.6, 7.6, 14.4, 15.0, .6, .6, 1.4, 1.4)
    tray = rect(3.2, 18.0, 20.8, 21.2, 1.6, 1.6, 1.6, 1.6)
    return unary_union([head, stem, tray])


def crop():
    a = line([(6.4, 2.6), (6.4, 17.6), (21.4, 17.6)], 2.8)
    b = line([(2.6, 6.4), (17.6, 6.4), (17.6, 21.4)], 2.8)
    return unary_union([a, b])


def image():
    frame = rect(2.4, 3.6, 21.6, 20.4, R, R, R, R)
    hills = rpoly([(2.4, 18.6, 0), (8.8, 11.4, 1.2), (13.0, 15.6, .6), (15.8, 13.0, 1.2), (21.6, 18.6, 0), (21.6, 20.4, 0), (2.4, 20.4, 0)])
    sun = circle(16.2, 8.6, 2.0)
    return frame.difference(hills.buffer(GAP * .5).difference(hills)).difference(sun)


def eye():
    lens = circle(12, 5.0, 12.0).intersection(circle(12, 19.0, 12.0))
    return lens.difference(circle(12, 12, 4.0)).union(circle(12, 12, 2.4))


def eye_off():
    slash = line([(3.6, 3.6), (20.4, 20.4)], 2.4)
    return unary_union([eye().difference(slash.buffer(1.1)), slash])


def globe():
    disc = circle(12, 12, 9.8)
    cuts = unary_union([line([(2.2, 12.0), (21.8, 12.0)], GAP),
                        circle(12, 12, 4.6).buffer(GAP / 2).difference(circle(12, 12, 4.6).buffer(-GAP / 2)).intersection(rect(7, 1, 17, 23, 0, 0, 0, 0))])
    mer = affinity.scale(circle(12, 12, 9.8).buffer(GAP / 2).difference(circle(12, 12, 9.8).buffer(-GAP / 2)), .46, 1, origin=(12, 12))
    return disc.difference(cuts).difference(mer)


def moon():
    return circle(12, 12, 9.6).difference(circle(16.4, 8.0, 7.4))


def layers():
    top = rpoly([(12, 2.6, 1.2), (21.6, 8.2, 1.2), (12, 13.8, 1.2), (2.4, 8.2, 1.2)])
    mid = line([(3.0, 12.6), (12, 17.8), (21.0, 12.6)], 2.4)
    low = line([(3.0, 16.8), (12, 22.0), (21.0, 16.8)], 2.4)
    return unary_union([top, mid, low])


def translate():
    bubble = rpoly([(2.6, 3.2, R), (21.4, 3.2, R), (21.4, 16.6, R), (10.4, 16.6, .6), (5.6, 21.4, .6), (5.8, 16.6, .6), (2.6, 16.6, R)])
    lines = unary_union([bar(6.6, 8.0, 17.4, 2.2), bar(6.6, 12.0, 13.4, 2.2)])
    return bubble.difference(lines)


def book():
    return B.manga()


def chapter_mark():
    return B.bookmark().difference(line([(8.4, 9.4), (11.0, 12.0), (15.6, 7.4)], 2.2))


def scroll():
    page = rect(5.4, 2.4, 18.6, 21.6, R, R, R, R)
    arrow = unary_union([line([(12, 6.4), (12, 13.6)], 2.4), arrow_head((12, 18.6), 90, 5.0)])
    return page.difference(arrow.buffer(.1))


def fit_width():
    page = rect(2.4, 4.4, 21.6, 19.6, R, R, R, R)
    arrows = unary_union([line([(7.6, 12), (16.4, 12)], 2.2), arrow_head((5.2, 12), 180, 4.0), arrow_head((18.8, 12), 0, 4.0)])
    return page.difference(arrows)


def fit_height():
    return affinity.rotate(fit_width(), 90, origin=(12, 12))


def zoom():
    return unary_union([F.search().difference(circle(10.4, 10.4, 4.9)), circle(10.4, 10.4, 4.9).difference(unary_union([bar(7.2, 10.4, 13.6, 2.0), affinity.rotate(bar(7.2, 10.4, 13.6, 2.0), 90, origin=(10.4, 10.4))]))]).difference(unary_union([bar(7.2, 10.4, 13.6, 2.0), affinity.rotate(bar(7.2, 10.4, 13.6, 2.0), 90, origin=(10.4, 10.4))]))


def gap():
    return unary_union([rect(4.0, 2.4, 20.0, 9.2, R, R, r, r), rect(4.0, 14.8, 20.0, 21.6, r, r, R, R), bar(8.4, 12.0, 15.6, 1.6)])


def skip_next():
    return B.nexttrack()


def skip_prev():
    return mirror(B.nexttrack())


def pages():
    """صفحة صفحة: ورقة واحدة بطيّة في زاويتها، وسهمان صغيران على جانبيها (تقليب)، لا تشبه الشريط الجانبي."""
    page = rpoly([(7.0, 2.6, R), (14.2, 2.6, .4), (17.0, 5.4, .4), (17.0, 21.4, R), (7.0, 21.4, R)])
    fold = rpoly([(14.2, 2.6, .2), (17.0, 5.4, .2), (14.2, 5.4, .6)])
    left = line([(4.2, 9.4), (1.8, 12.0), (4.2, 14.6)], 2.0)
    right = line([(19.8, 9.4), (22.2, 12.0), (19.8, 14.6)], 2.0)
    return unary_union([page.difference(fold.buffer(GAP * .5)), left, right])


def flag():
    pole = line([(5.0, 3.0), (5.0, 21.4)], 2.6)
    cloth = rpoly([(5.0 + GAP + 1.3, 2.8, 1.0), (20.4, 2.8, 1.0), (16.8, 8.4, .6), (20.4, 14.0, 1.0), (5.0 + GAP + 1.3, 14.0, 1.0)])
    return unary_union([pole, cloth])


def members():
    return B.friends()


ICONS = {
    # التنقّل
    'sidebar': ('الشريط الجانبي', F.sidebar), 'back': ('رجوع', F.back), 'chevron': ('سهم', chevron),
    'chevronDown': ('سهم لأسفل', chevron_down), 'close': ('إغلاق', F.close), 'more': ('المزيد', F.more), 'puzzle': ('الإضافات (قطعة)', F.apps),
    # التواصل
    'bell': ('الإشعارات', bell), 'mic': ('الصوت (مايك)', mic), 'reply': ('رد', reply), 'send': ('إرسال', send), 'share': ('مشاركة', share),
    'members': ('الأعضاء', members), 'switchUser': ('تبديل الحساب', switch_user), 'logout': ('خروج', logout),
    # الحالة
    'activity': ('النشاط', activity), 'bolt': ('سريع', bolt), 'magnet': ('مغناطيس', magnet), 'flame': ('رائج', flame), 'star': ('تقييم', star),
    'hourglass': ('انتظار', hourglass), 'calendar': ('الموعد', calendar), 'alert': ('تنبيه', alert), 'flag': ('بلّغ', flag), 'offline': ('بلا اتصال', offline),
    'info': ('معلومات', B.info), 'lock': ('قفل', B.lock), 'shield': ('حماية', B.shield), 'server': ('الخادم', B.server),
    # الأفعال
    'plus': ('إضافة', plus), 'check': ('تم', tick), 'copy': ('نسخ', copy), 'edit': ('تعديل', edit), 'trash': ('حذف', B.trash),
    'filter': ('تصفية', filter_), 'sort': ('ترتيب', sort), 'downloaded': ('محمّل', downloaded), 'upload': ('رفع', upload),
    'refresh': ('تحديث', B.sync), 'camera': ('لقطة', B.camera), 'image': ('صورة', image), 'crop': ('قص', crop), 'palette': ('المظهر', B.palette),
    # القراءة والمشاهدة
    'book': ('كتاب', book), 'chapterMark': ('علامة فصل', chapter_mark), 'eye': ('إظهار', eye), 'eyeOff': ('إخفاء', eye_off), 'globe': ('الويب', globe),
    'scroll': ('تمرير عمودي', scroll), 'pages': ('صفحة صفحة', pages), 'fitWidth': ('ملء العرض', fit_width), 'fitHeight': ('ملء الارتفاع', fit_height),
    'zoom': ('تكبير', zoom), 'gap': ('المسافة', gap), 'moon': ('داكن', moon), 'layers': ('طبقات', layers), 'translate': ('ترجمة', translate),
    'play': ('تشغيل', B.playtri), 'pause': ('إيقاف مؤقت', B.pause), 'skipNext': ('التالي', skip_next), 'skipPrev': ('السابق', skip_prev),
}

if __name__ == '__main__':
    out = {}
    for k, (label, fn) in ICONS.items():
        g = fn().buffer(0)
        out[k] = {'label': label, 'd': d_of(g)}
    (HERE / 'solid-app.json').write_text(json.dumps(out, ensure_ascii=False))
    print('ok', len(out))
