"""نموذج الإعدادات الجديدة كاملة (للمراجعة، لا يمس التطبيق). الترتيب من AUDIT.ar.md،
ومحتوى كل صفحة من الكود الحالي (settings-center.js وrenderSettings في shell.js وStoragePlugin.kt).
التشغيل: python3 docs/brand/settings/build.py
"""
import json
import sys
from pathlib import Path
HERE = Path(__file__).parent
sys.path.insert(0, str(HERE.parent / 'icons'))
from page import OLD, P  # noqa: E402

LOOKS = '../../../apps/web/v35/looks'


def ic(k, size=22):
    body = f'<path fill-rule="evenodd" fill="currentColor" d="{P[k]["d"]}"/>' if k in P else OLD[k][1]
    return f'<svg width="{size}" height="{size}" viewBox="0 0 24 24" aria-hidden="true">{body}</svg>'


CHEV = '<svg class="chev" width="18" height="18" viewBox="0 0 24 24" aria-hidden="true"><path d="M14.5 6 8.5 12l6 6" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>'
BACK = '<svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true"><path d="M9.5 6l6 6-6 6" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>'
CHECK = '<svg width="14" height="14" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.2 4.2L19 7" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"/></svg>'

# ألوان الأقسام أمثلة لما يختاره المستخدم
SECTIONS = [('anime', 'أنمي', '#4c8dff'), ('manga', 'مانجا', '#a36bff'), ('cinema', 'سينما', '#ff4d5e')]
STYLES = {
    'anime': [('core', 'المحور', 'الغلاف في النص والشعار تحته'), ('platform', 'المنصة', 'الغلاف والتشغيل يرافقانك'),
              ('card', 'البطاقة الطائرة', 'غلاف مائل وحلقات تُسحب'), ('screen', 'شاشة السينما', 'البنر شاشة والحلقات خط زمني'),
              ('episode', 'الحلقة أولًا', 'ما ستكمله الآن في الأعلى')],
    'manga': [('page', 'كلاسيكي', 'الغلاف وبجانبه الاسم، ثم القصة والفصول'), ('gallery', 'المعرض', 'الغلاف في الوسط وتبويبات'),
              ('profile', 'الملف', 'صورة العمل العريضة وثلاثة أرقام'), ('resume', 'من حيث وقفت', 'الفصل التالي أولًا وشبكة أرقام'),
              ('webtoon', 'ويبتوني', 'الفن طوليًا وإيقاع الإصدار')],
    'cinema': [('current', 'الأساسي', 'الخلفية والمعلومات تحتها'), ('premiere', 'العرض الأول', 'الخلفية شاشة كاملة والتشغيل عليها'),
               ('poster', 'الملصق', 'ملصق العمل في أجواء خلفيته'), ('marquee', 'الشريط العريض', 'البنر كاملًا بلا قص'),
               ('series', 'المسلسل أولًا', 'المواسم بلقطاتها قبل القصة')],
}

# الرئيسية: (مفتاح، أيقونة، عنوان، سطر)
HOME = [
    ('تجربتك', [
        ('appearance', 'palette', 'المظهر', 'ألوان الأقسام وأنماط الصفحات'),
        ('alerts', 'bell', 'الإشعارات', 'الجوال وداخل التطبيق والأنواع'),
        ('playback', 'play', 'التشغيل والقراءة', 'الترجمة العربية وملفاتها'),
    ]),
    ('المحتوى', [
        ('addons', 'addons', 'الإضافات والمصادر', '12 إضافة من 3 مستودعات'),
        ('storage', 'download', 'التحميلات والتخزين', 'VANTARA يأخذ 4.2 GB'),
    ]),
    ('أنت', [
        ('privacy', 'lock', 'الخصوصية والأصدقاء', 'ما يراه أصدقاؤك وما تراه أنت'),
        ('account', 'shield', 'الحساب والأمان', 'رمز PIN وتبديل الحساب'),
        ('sync', 'sync', 'المزامنة والنسخ الاحتياطي', 'آخر مزامنة قبل دقيقتين'),
    ]),
    ('', [
        ('about', 'info', 'المساعدة وعن التطبيق', 'بلّغ عن مشكلة، ما الجديد، الإصدار'),
        ('advanced', 'sliders', 'المتقدم', 'أدوات Debug ومنطقة الخطر'),
    ]),
]
TITLES = {k: t for _, rows in HOME for k, _, t, _ in rows}

# الصفوف: t مفتاح، s مفتاح فرعي، r رابط بقيمة، v قيمة فقط، d خطر، k علامة اختيار بحجم
PANES = {
    'alerts': ('ما يوصلك وأين يظهر. كل نوع يتحكم فيه وحده.', [
        ('على الجوال', [('t', 'bell', 'إشعارات الجوال', 'تجيك والتطبيق مقفل، خلال ربع ساعة تقريبًا', True),
                        ('t', 'lock', 'المحتوى على شاشة القفل', 'مطفأ: «رسالة جديدة» بلا اسم ولا نص', False),
                        ('r', 'sliders', 'إعدادات الجوال للإشعارات', 'الصوت والاهتزاز لكل نوع', None)]),
        ('داخل التطبيق', [('t', 'spark', 'التنبيهات المنبثقة', 'لحظة وصولها والتطبيق مفتوح', True)]),
        ('@preview', None),
        ('الأنواع', [('t', 'friends', 'رسائل المجلس', 'لما أحد يكتب في المجلس', True),
                     ('t', 'bookmark', 'جديد المفضلة', 'فصل أو حلقة جديدة لعمل في مفضلتك', True),
                     ('r', 'grid', 'باقي الأنواع', 'الترشيحات والدعوات والتفاعلات', 'الكل')]),
    ]),
    'playback': ('الترجمة العربية لفصول المانجا، وملفاتها على جهازك.', [
        ('الترجمة', [('t', 'manga', 'الترجمة العربية', 'تترجم فصول التكملة الإنجليزية إلى العربية', True),
                     ('r', 'download', 'قائمة الترجمة', 'الفصول اللي تُترجم مقدمًا: إيقاف، استئناف، إلغاء', '2 شغّالة'),
                     ('v', 'chart', 'صرف الترجمة هالشهر', 'حصتك هالأسبوع: 140 صفحة و6 فصول', '38 ريال')]),
        ('ملفات الترجمة على الجوال', [('v', 'download', 'ملفات الترجمة منزّلة', 'الإصدار 3.2. الترجمة تشتغل على الجهاز بلا خادم', '310 MB'),
                                      ('r', 'sync', 'تحديث ملفات الترجمة', 'نزل إصدار أحدث (3.3)', None),
                                      ('d', 'trash', 'حذف ملفات الترجمة', 'يحرّر 310 MB. الصفحات المترجمة المحفوظة تبقى', None)]),
    ]),
    'addons': ('كل مصادر المحتوى إضافات تختارها أنت. VANTARA ما فيه مصادر مدمجة.', [
        ('المصادر', [('r', 'addons', 'الإضافات المثبتة', 'المانجا والأنمي والسينما', '12'),
                     ('r', 'library', 'المستودعات', 'من أين تأتي الإضافات وتحديثاتها', '3'),
                     ('r', 'spark', 'تحديثات الإضافات', 'كلها محدّثة', None)]),
        ('الويب فقط', [('r', 'shield', 'جسرك الخاص', 'غير مضبوط: المصادر التي تسمح تُقرأ مباشرة، وغيرها يحتاجه', None)]),
    ]),
    'storage': ('كم يأخذ VANTARA من جوالك، وما يُحذف منه بأمان.', [
        ('@storage', None),
        ('مؤقت: يُحذف بأمان', [('k', 'play', 'بقايا بث التورنت', 'لا تحتاجها؛ الحلقة تُبث من جديد إن فتحتها', '1.1 GB', True),
                               ('k', 'play', 'كاش المشغّل', 'مقاطع الفيديو المؤقتة', '420 MB', True),
                               ('k', 'manga', 'صفحات المانجا المؤقتة', 'تُجلب من جديد عند القراءة', '610 MB', True),
                               ('k', 'palette', 'كاش الواجهة والصور', 'حسابك ومكتبتك وتحميلاتك لا تتأثر', '140 MB', True),
                               ('k', 'sync', 'ملفات التحديث', 'لا حاجة لها بعد التثبيت', '64 MB', True),
                               ('k', 'manga', 'صفحات الترجمة المحفوظة', 'تُترجم من جديد إن فتحتها', '85 MB', False)]),
        ('@delete', None),
        ('محفوظ لك', [('r', 'download', 'الحلقات والأفلام المحمّلة', 'تُدار من «التحميلات»', '1.2 GB'),
                      ('v', 'library', 'أغلفة المكتبة المحفوظة', 'تُعرض بها مكتبتك بلا إنترنت', '38 MB'),
                      ('r', 'manga', 'نماذج الترجمة المحلية', 'تُدار من «التشغيل والقراءة»', '310 MB'),
                      ('v', 'bookmark', 'المقاطع المحفوظة', 'مقاطع حفظتها من المشغّل', '25 MB'),
                      ('r', 'addons', 'الإضافات والمصادر', 'تُدار من «الإضافات»', '12 MB')]),
    ]),
    'privacy': ('ما يشوفه أصدقاؤك منك، وما تشوفه أنت منهم.', [
        ('ما يراه أصدقاؤك', [('t', 'chart', 'إحصائيات المتابعة', 'مدتك وتقدّمك في صفحة العمل', True),
                             ('s', 'clock', 'إظهار مدة المتابعة', None, True),
                             ('s', 'check', 'إظهار التقدم', 'الفصول والحلقات المكتملة', True),
                             ('t', 'play', 'عرض ماذا أشاهد الآن', 'العمل اللي تقرأه أو تشاهده الحين', True),
                             ('t', 'history', 'إظهار آخر المشاهدات في ملفي', 'تظهر في ملفّك عند أصدقائك', False),
                             ('t', 'bookmark', 'إظهار إنهاء الفصول والحلقات', '«خلّص الفصل 72» و«أنهى الحلقة 8»', True)]),
        ('ما تراه أنت', [('r', 'friends', 'نشاط أصدقائك في القراءة', 'في «آخر ما صار». يخصّك وحدك', 'ظاهر')]),
    ]),
    'account': ('حسابك وطريقة دخوله، وأمانه.', [
        ('الأمان', [('r', 'lock', 'رمز PIN', '4 أرقام، يُطلب كل ما فُتح حسابك', 'مفعّل'),
                    ('r', 'shield', 'اعتماد جوال جديد', 'برمز الجوال الجديد', None)]),
        ('الحساب', [('r', 'user', 'تبديل الحساب', None, None)]),
        ('', [('d', 'trash', 'حذف الحساب', 'يحذف حسابك ومكتبتك وتقدّمك نهائيًا', None)]),
    ]),
    'sync': ('مكتبتك وتقدّمك يُحفظان في حسابك ويصلان أجهزتك.', [
        ('المزامنة', [('o', 'sync', 'حالة المزامنة', 'آخر مرة قبل دقيقتين', 'متزامن'),
                      ('r', 'friends', 'زامن الآن', 'آمن: يرسل ويجيب آخر التغييرات', None)]),
        ('نسختي', [('r', 'download', 'صدّر نسختي', 'مكتبتك وتقدمك وقوائمك وإعداداتك وإضافاتك في ملف', None),
                   ('r', 'library', 'استعد من ملف', 'يضيف ما ينقص حسابك ولا يغيّر الأحدث', None)]),
        ('المحذوف', [('r', 'trash', 'أرشيف الأعمال المحذوفة', 'المحذوف من التطبيق، أعده متى شئت', '3')]),
    ]),
    'about': ('', [
        ('المساعدة', [('r', 'spark', 'بلّغ عن مشكلة', 'قل لنا وش صار', None)]),
        ('عن التطبيق', [('r', 'spark', 'ما الجديد', 'VANTARA 0.3.0', None),
                        ('v', 'info', 'الإصدار', 'أندرويد', '0.3.0'),
                        ('r', 'sync', 'تحديث التطبيق', 'عندك آخر نسخة', None)]),
    ]),
    'advanced': ('أدوات الفحص والتشخيص. تظهر في Debug وحده، وبعضها للمالك فقط.', [
        ('الواجهة', [('r', 'sync', 'الرجوع للواجهة الأصلية', 'يلغي تحديثات الواجهة ويرجع للنسخة المدمجة في التطبيق', None)]),
        ('أدوات Debug', [('t', 'chart', 'إظهار التشخيصات', 'أدوات الفحص على هذا الجهاز فقط', True),
                         ('r', 'addons', 'فحص المصادر', 'القائمة، البحث، الفصول، الصفحات، الصور، والأغلفة', None),
                         ('r', 'anime', 'صحة مصادر الأنمي', 'نجاح كل مصدر وآخر نجاح أو فشل', None),
                         ('r', 'cinema', 'أداء مصادر السينما', 'أول تشغيل صالح لكل مصدر وسيرفر', None),
                         ('r', 'manga', 'أداء الترجمة', 'زمن كل مرحلة لكل صفحة وفصل', '2.4 ث/صفحة'),
                         ('r', 'sync', 'معاينة شاشة التحديث الإجباري', None, None)]),
        ('مجمّعات الخادم (المالك)', [('v', 'chart', 'حالة المجمّعات', 'حالة الخادم وآخر محاولة لكل مجمّع', 'هجين مخفّض'),
                                     ('r', 'sync', 'هجين مخفّض', 'المانجا + الأنمي 30د، المسلسلات 120د، الأفلام 360د', None),
                                     ('r', 'manga', 'مانجا محلية', 'إطفاء مجمّعات المانجا', None),
                                     ('r', 'shield', 'محلي حصري', 'إيقاف كل المجمّعات القديمة', None)]),
        ('منطقة الخطر (المالك)', [('d', 'shield', 'عنوان الخادم', 'غلط فيه يفصل التطبيق عن حساباتكم', None),
                                 ('d', 'sync', 'أعد بناء البيانات المحلية', 'يمسح ما على الجهاز ويجيبه من الخادم من جديد', None),
                                 ('d', 'info', 'عمليات رفضها الخادم', None, '2')]),
    ]),
}

# المظهر: كتل خاصة ثم صفوف
APPEAR_ROWS = [
    ('ألوان الأقسام', [('c', '#4c8dff', 'لون الأنمي', 'الأزرار والتحديد ومؤشر التنقل', 'أزرق'),
                       ('c', '#a36bff', 'لون المانجا', 'الأزرار والتحديد ومؤشر التنقل', 'بنفسجي'),
                       ('c', '#ff4d5e', 'لون السينما', 'الأزرار والتحديد ومؤشر التنقل', 'أحمر'),
                       ('c', '#e6e6ec', 'لون الموحد', 'لون الواجهة حين توحّد المحتوى', 'أبيض')]),
    ('الخلفية والمادة', [('t', 'palette', 'الخلفية الداكنة الصريحة', 'أسود كامل. على شاشات OLED يوفّر شيئًا من الطاقة', True),
                         ('t', 'spark', 'التأثير الزجاجي (تجريبي)', 'قيد التطوير وفيه مشاكل معروفة', False)]),
    ('أنماط العرض', [('t', 'grid', 'توحيد المحتوى', 'رئيسية ومكتبة وبحث واحد لكل أعمالك', False),
                     ('t', 'library', 'النمط الموحد', 'صفحة عمل واحدة الشكل للأقسام الثلاثة', False)]),
]


def V(text, cls='val'):
    d = ' dir="ltr"' if any(u in str(text) for u in ('MB', 'GB', '0.')) else ''
    return f'<span class="{cls}"{d}>{text}</span>'


def control(r):
    kind = r[0]
    if kind in 't s':
        return f'<input class="sw" type="checkbox" role="switch"{" checked" if r[4] else ""} aria-label="{r[2]}">'
    if kind == 'k':
        return f'{V(r[4])}<span class="ck{" on" if r[5] else ""}" role="checkbox" aria-checked="{str(r[5]).lower()}">{CHECK}</span>'
    if kind == 'o':
        return f'<span class="val ok"><i></i>{r[4]}</span>'
    if kind == 'v':
        return V(r[4])
    if kind == 'c':
        return f'{V(r[4])}{CHEV}'
    return (V(r[4]) if r[4] else '') + CHEV


def row_html(r):
    kind, icon, title, sub = r[:4]
    lead = f'<i class="chip" style="--c:{icon}"></i>' if kind == 'c' else ic(icon)
    tag = 'label' if kind in 'tsk' else 'button'
    cls = {'s': ' subrow', 'd': ' danger', 'v': ' static', 'o': ' static'}.get(kind, '')
    small = f'<small>{sub}</small>' if sub else ''
    return f'<{tag} class="row{cls}">{lead}<span class="tx"><strong>{title}</strong>{small}</span>{control(r)}</{tag}>'


def group_html(label, rows):
    return f'<section class="grp">{f"<h3>{label}</h3>" if label else ""}<div class="card">{"".join(row_html(r) for r in rows)}</div></section>'


def preview_html():
    n = lambda title, text: (f'<div class="nt"><span class="nt-ic">V</span><span class="tx"><span class="nt-h"><b>VANTARA</b><i>الآن</i></span>'
                             f'<strong>{title}</strong><small>{text}</small></span></div>')
    return ('<section class="grp"><h3>كيف يظهر</h3><div class="card pv">'
            f'<div><span class="pv-l">الجوال مفتوح</span>{n("صديقك في المجلس", "الحلقة 8 نار، لا تفوتها")}</div>'
            f'<div><span class="pv-l">شاشة القفل والمحتوى مطفأ</span>{n("رسالة جديدة", "افتح VANTARA لقراءتها")}</div>'
            '</div></section>')


STORE = [('التحميلات', 1.2, '#f2f2f2'), ('مؤقت يُحذف', 2.4, '#8a8a8a'), ('الترجمة', .4, '#5a5a5a'), ('غيره', .2, '#333')]


def storage_html():
    total = sum(x[1] for x in STORE)
    bar = ''.join(f'<i style="flex:{v};background:{c}"></i>' for _, v, c in STORE)
    legend = ''.join(f'<span><i style="background:{c}"></i>{n}<b dir="ltr">{v:.1f} GB</b></span>' for n, v, c in STORE)
    return (f'<section class="grp"><div class="card store"><div class="st-top"><strong dir="ltr">{total:.1f} GB</strong><small>يأخذها VANTARA من جوالك</small></div>'
            f'<div class="st-bar">{bar}</div><div class="st-leg">{legend}</div></div></section>')


def delete_html():
    return '<button class="cta">احذف المحدد · <span dir="ltr">2.3 GB</span></button>'


def blocks_html(blocks):
    out = []
    for label, rows in blocks:
        if label == '@preview':
            out.append(preview_html())
        elif label == '@storage':
            out.append(storage_html())
        elif label == '@delete':
            out[-1] = out[-1].replace('</div></section>', '</div>' + delete_html() + '</section>')
        else:
            out.append(group_html(label, rows))
    return out


def tiles_html(section):
    return ''.join(f'<button class="tile{" on" if i == 0 else ""}"><span class="shot"><img src="{LOOKS}/work-{section}-{sid}-phone.webp" alt="" loading="lazy"></span>'
                   f'<strong>{name}</strong><small>{note}</small></button>' for i, (sid, name, note) in enumerate(STYLES[section]))


def switch_html():
    return '<div class="gs" role="radiogroup" aria-label="القسم">' + ''.join(
        f'<button class="{"on" if i == 0 else ""}" role="radio" aria-checked="{str(i == 0).lower()}" data-s="{k}" style="--c:{c}">{ic(k, 20)}<span>{t}</span></button>'
        for i, (k, t, c) in enumerate(SECTIONS)) + '</div>'


def appearance_blocks():
    work = (f'<section class="grp"><h3>صفحة العمل</h3><div class="card look">{switch_html()}'
            f'<div class="tiles" data-tiles>{tiles_html("anime")}</div></div></section>')
    return [work] + [group_html(l, r) for l, r in APPEAR_ROWS]


def pane_blocks(key):
    return appearance_blocks() if key == 'appearance' else blocks_html(PANES[key][1])


def intro(key):
    return 'شكل صفحات العمل لكل قسم، وألوان الأقسام، والخلفية.' if key == 'appearance' else PANES[key][0]


def home_rows(active=None):
    out = []
    for label, rows in HOME:
        items = ''.join(
            f'<button class="row{" on" if k == active else ""}" data-k="{k}">{ic(i)}<span class="tx"><strong>{t}</strong><small>{s}</small></span>'
            + ('<span class="dots">' + ''.join(f'<i style="--c:{c}"></i>' for _, _, c in SECTIONS) + '</span>' if k == 'appearance' else '')
            + f'{CHEV}</button>' for k, i, t, s in rows)
        out.append(f'<section class="grp">{f"<h3>{label}</h3>" if label else ""}<div class="card">{items}</div></section>')
    return ''.join(out)


def head_block():
    return (f'<button class="acct" data-k="account"><span class="av">ح</span><span class="tx"><strong>حسابي</strong><small>الحساب والأمان</small></span>{CHEV}</button>'
            f'<button class="row owner">{ic("shield")}<span class="tx"><strong>لوحة المالك</strong><small>تظهر لحساب المالك وحده</small></span>{CHEV}</button>'
            f'<label class="search">{ic("search", 20)}<input placeholder="ابحث في الإعدادات" aria-label="ابحث في الإعدادات"></label>')


def phone(inner):
    return f'<figure class="phone"><div class="scr">{inner}</div></figure>'


def phone_pane(key):
    return phone(f'<header class="top sub"><button class="back" aria-label="رجوع">{BACK}</button><h2>{TITLES[key]}</h2></header>'
                 + (f'<p class="intro">{intro(key)}</p>' if intro(key) else '') + ''.join(pane_blocks(key)))


def desk_pane(key):
    blocks = pane_blocks(key)
    if key == 'appearance':
        body = f'<div class="wide">{blocks[0]}</div><div class="cols"><div class="col">{blocks[1]}</div><div class="col">{"".join(blocks[2:])}</div></div>'
    else:
        weights = [b.count('class="row') + 2 for b in blocks]
        half, acc, cut = sum(weights) / 2, 0, len(blocks)
        for i, w in enumerate(weights):
            acc += w
            if acc >= half:
                cut = i + 1
                break
        a, b = blocks[:cut], blocks[cut:]
        body = f'<div class="cols"><div class="col">{"".join(a)}</div><div class="col">{"".join(b)}</div></div>'
    p = intro(key)
    return f'<section class="dpane" data-pane="{key}"{"" if key == "alerts" else " hidden"}><header class="ptop"><h1>{TITLES[key]}</h1>{f"<p>{p}</p>" if p else ""}</header>{body}</section>'


ORDER = [k for _, rows in HOME for k, *_ in rows]
phone_main = phone(f'<header class="top"><h1>الإعدادات</h1></header>{head_block()}{home_rows()}<p class="ver">VANTARA 0.3.0</p>')
desktop = f'<div class="desk"><aside class="nav">{head_block()}{home_rows("alerts")}</aside><main class="pane">{"".join(desk_pane(k) for k in ORDER)}</main></div>'
tiles_data = json.dumps({s: tiles_html(s) for s in STYLES}, ensure_ascii=False)

CSS = (HERE / 'style.css').read_text()
html = f'''<!DOCTYPE html>
<html lang="ar" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>VANTARA — الإعدادات</title>
<style>{CSS}</style></head><body><main class="doc">
<h1>الإعدادات: نموذج 02، كل الصفحات</h1>
<p>الترتيب من المراجعة، والمحتوى من كود التطبيق الحالي. أبيض وأسود. اللون في ثلاثة أماكن فقط لأنه هو الإعداد نفسه أو حالة: ألوان الأقسام، ومفتاح القسم في المظهر، والخطر والحالة. الأرقام أمثلة.</p>
<h2>الكمبيوتر (اضغط الفئات)</h2>
{desktop}
<h2>الجوال: الرئيسية ثم كل صفحة</h2>
<div class="phones">{phone_main}{"".join(phone_pane(k) for k in ORDER)}</div>
</main>
<script>
const TILES = {tiles_data};
document.querySelectorAll('.gs').forEach(g => g.querySelectorAll('button').forEach(b => b.addEventListener('click', () => {{
  if (b.classList.contains('on')) return;
  g.querySelectorAll('button').forEach(x => {{ x.classList.toggle('on', x === b); x.classList.remove('pop'); x.setAttribute('aria-checked', x === b); }});
  void b.offsetWidth; b.classList.add('pop');
  g.parentElement.querySelector('[data-tiles]').innerHTML = TILES[b.dataset.s];
}})));
document.addEventListener('click', e => {{
  const t = e.target.closest('.tile'); if (t) t.parentElement.querySelectorAll('.tile').forEach(x => x.classList.toggle('on', x === t));
  const c = e.target.closest('.ck'); if (c) {{ c.classList.toggle('on'); c.setAttribute('aria-checked', c.classList.contains('on')); }}
}});
const desk = document.querySelector('.desk');
desk.querySelectorAll('.nav [data-k]').forEach(r => r.addEventListener('click', () => {{
  desk.querySelectorAll('.nav .row').forEach(x => x.classList.toggle('on', x.dataset.k === r.dataset.k));
  desk.querySelectorAll('.dpane').forEach(p => p.hidden = p.dataset.pane !== r.dataset.k);
  desk.querySelector('.pane').scrollTop = 0;
}}));
</script></body></html>'''
(HERE / 'index.html').write_text(html)
print('ok', len(ORDER))
