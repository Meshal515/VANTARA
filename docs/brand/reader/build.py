"""نموذج القارئ الجديد بكل أقسامه (قيد المراجعة، لا يمس التطبيق). الترتيب من reader.js الحالي:
الترويسة (رجوع، العمل والفصل، ترجمة، فريم، ⋮)، والأسفل (السابق، الصفحات، التالي)، وأوراقه كلها.
الصفحات هنا أغلفة حقيقية من AniList مكان صفحات الفصل.
التشغيل: python3 docs/brand/reader/build.py
"""
import json
import sys
from pathlib import Path
HERE = Path(__file__).parent
sys.path.insert(0, str(HERE.parent / 'icons'))
from page import OLD, P  # noqa: E402

ART = json.loads((HERE / 'art.json').read_text())['data']['Page']['media']
PAGES = [ART[1]['coverImage']['extraLarge'], ART[1]['bannerImage'], ART[0]['coverImage']['extraLarge'], ART[3]['coverImage']['extraLarge'], ART[2]['coverImage']['extraLarge']]


def ic(k, size=22):
    body = f'<path fill-rule="evenodd" fill="currentColor" d="{P[k]["d"]}"/>' if k in P else OLD[k][1]
    return f'<svg width="{size}" height="{size}" viewBox="0 0 24 24" aria-hidden="true">{body}</svg>'


CHEV = '<svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true"><path d="M9.5 6l6 6-6 6" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></svg>'
DOWN = '<svg width="14" height="14" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 9.5l6 6 6-6" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round"/></svg>'
TICK = '<svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.2 4.2L19 7" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"/></svg>'
CUR, TOTAL, PAGE, PAGES_N = 120, 201, 12, 38


def seg(items, on):
    return '<div class="seg2">' + ''.join(f'<button class="{"on" if i == on else ""}">{t}</button>' for i, t in enumerate(items)) + '</div>'


def pages(n=5):
    return '<div class="pages">' + ''.join(f'<img src="{PAGES[i % len(PAGES)]}" alt="">' for i in range(n)) + '</div>'


def top(tl_on=False):
    tl = f'<button class="tlb{" on" if tl_on else ""}">{ic("cc", 18)}<span>ترجمة</span></button>'
    return (f'<header class="rt"><button class="ib">{CHEV}</button><button class="tt"><b dir="ltr">Solo Leveling</b><small>الفصل {CUR} {DOWN}</small></button>'
            f'<span class="rtl">{tl}<button class="ib">{ic("camera", 21)}</button><button class="ib">{ic("more", 21)}</button></span></header>')


def bottom():
    # بالعربي: السابق يمين والتالي يسار، والشريط يمتلئ من اليمين
    return (f'<footer class="rb"><button class="nav pv">{ic("nexttrack", 18)}<span>السابق</span></button>'
            f'<div class="prog"><span class="pl" dir="ltr">{PAGE} / {PAGES_N}</span><div class="scrub"><i style="width:{PAGE * 100 // PAGES_N}%"></i><b style="right:{PAGE * 100 // PAGES_N}%"></b></div></div>'
            f'<button class="nav nx"><span>التالي</span>{ic("nexttrack", 18)}</button></footer>')


def sheet(title, body, meta=None, tall=False):
    m = f'<span class="meta">{meta}</span>' if meta else ''
    return f'<div class="sh{" tall" if tall else ""}"><i class="grip"></i><header><h2>{title}</h2>{m}</header><div class="sb">{body}</div></div>'


def row(title, sub=None, on=False, lead=None, trail=None, cls=''):
    return (f'<button class="rw {cls}{" on" if on else ""}">{lead or ""}<span class="tx"><strong>{title}</strong>{f"<small>{sub}</small>" if sub else ""}</span>'
            f'{trail or ""}<span class="ck">{TICK if on else ""}</span></button>')


def chapters():
    rows = []
    for n in range(CUR + 3, CUR - 6, -1):
        state = 'cur' if n == CUR else ('read' if n < CUR else '')
        local = f'<span class="loc">{ic("download", 15)}</span>' if n in (CUR + 1, CUR, CUR - 1) else ''
        mark = '<span class="rd">مقروء</span>' if n < CUR else ''
        title = ['البوابة الحمراء', 'الصياد الأخير', 'نهاية الصمت', 'ظل الملك', 'العودة', 'مستوى جديد', 'الاختبار', 'الوعد', 'البداية'][CUR + 3 - n]
        rows.append(f'<button class="ch {state}"><span class="cn">الفصل {n}</span><span class="ct">{title}</span>{local}{mark}'
                    f'{"<span class=now>تقرأ الآن</span>" if n == CUR else ""}</button>')
    return sheet('الفصول', ''.join(rows), meta=str(TOTAL), tall=True)


def menu():
    body = (row('إعدادات القارئ', lead=ic('sliders', 20)) + row('معلومات الفصل', lead=ic('info', 20)) + row('الترجمة العربية', 'ذكية · تعمل الآن', lead=ic('cc', 20))
            + row('المصدر', 'Asura · نفس الفصل في مصدرين آخرين', lead=ic('server', 20)) + row('رشّح هذا الفصل', lead=ic('spark', 20))
            + row('اقرأ مع أصدقائك', lead=ic('friends', 20)) + row('بلّغ عن مشكلة', lead=ic('info', 20), cls='quiet'))
    return sheet(f'الفصل {CUR}', body)


def settings():
    def blk(t, items, on, hint=None):
        h = f'<p class="hint">{hint}</p>' if hint else ''
        return f'<section class="blk"><h3>{t}</h3>{seg(items, on)}{h}</section>'
    def tog(t, sub, on):
        return (f'<label class="rw tg"><span class="tx"><strong>{t}</strong><small>{sub}</small></span>'
                f'<input class="sw" type="checkbox" role="switch"{" checked" if on else ""} aria-label="{t}"></label>')
    body = (blk('طريقة القراءة', ['تمرير عمودي', 'صفحة صفحة'], 0) + blk('المسافة بين الصفحات', ['بلا', 'صغيرة', 'كبيرة'], 0)
            + tog('التكبير بلمستين', 'لمستان سريعتان تكبّران الصفحة', True) + tog('التكبير بإصبعين', 'افتح إصبعيك على الصفحة لتكبيرها', True)
            + blk('تجهيز الفصل التالي', ['ذكي', 'Wi‑Fi فقط', 'دائمًا', 'أوقف'], 0, 'الذكي يجهّز الفصل كاملًا على Wi‑Fi، وقائمة صفحاته فقط على بيانات الجوال.'))
    return sheet('إعدادات القارئ', body)


def translate():
    body = (row('ذكية', 'الأدق، تاخذ ثواني أكثر', on=True, lead=ic('spark', 20)) + row('سريعة', 'أسرع، وأحيانًا تغلط', lead=ic('speed', 20))
            + row('اعرض الأصل', 'الصفحة كما هي بلا ترجمة', lead=ic('pages', 20)))
    return sheet('الترجمة العربية', body)


def source():
    body = ('<p class="note">نفس الفصل عند مصادر ثانية. التبديل يكمّل من نفس الصفحة.</p>'
            + row('Asura', '38 صفحة · قبل يومين', on=True, lead=ic('server', 20)) + row('Team X', '38 صفحة · قبل 3 أيام', lead=ic('server', 20))
            + row('Flame', '36 صفحة · قبل أسبوع', lead=ic('server', 20)))
    return sheet('المصدر', body)


def info():
    pairs = [('العمل', 'Solo Leveling'), ('المصدر', 'Asura'), ('الصفحات', '38'), ('المترجم', 'فريق الترجمة'), ('تاريخ الرفع', '2026/12/01'), ('حالتك', 'غير مقروء')]
    grid = ''.join(f'<span><small>{k}</small><b dir="auto">{v}</b></span>' for k, v in pairs)
    return sheet(f'الفصل {CUR}', f'<div class="ig">{grid}</div>')


def end_card():
    return (f'<div class="endc"><small>انتهى الفصل {CUR}</small><b>الفصل {CUR + 1} · البوابة الحمراء</b>'
            f'<button class="go">{ic("playtri", 16)}<span>الفصل التالي</span></button><span class="loc2">{ic("download", 15)} جاهز على جهازك</span></div>')


def frame_mode():
    return (f'<header class="rt fr"><button class="ib"><svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"/></svg></button><span class="tt"><b>فريم</b><small>صفحتان</small></span>'
            f'<button class="nextb">التالي</button></header>'
            f'<div class="tray"><div class="strip"><img src="{PAGES[0]}"><img src="{PAGES[2]}"></div><p>المس الصفحات لتضيفها أو تشيلها</p></div>')


def ph(inner, chrome=True, dim=False, extra=''):
    c = top() + bottom() if chrome else ''
    return f'<div class="rv phone{" dim" if dim else ""}">{pages()}{c}{extra}{inner}</div>'


PH = [
    ('القراءة (الأدوات مخفية)', ph('', chrome=False)),
    ('الأدوات ظاهرة', ph('')),
    ('الفصول (من اسم الفصل فوق)', ph(chapters(), dim=True)),
    ('⋮ خيارات الفصل', ph(menu(), dim=True)),
    ('إعدادات القارئ', ph(settings(), dim=True)),
    ('الترجمة العربية', ph(translate(), dim=True)),
    ('المصدر', ph(source(), dim=True)),
    ('معلومات الفصل', ph(info(), dim=True)),
    ('نهاية الفصل', ph(end_card(), chrome=False)),
    ('فريم: اختيار الصفحات', f'<div class="rv phone">{pages()}{frame_mode()}</div>'),
]


def pc(inner='', chrome=True, dim=False):
    c = top() + bottom() if chrome else ''
    return f'<div class="rv pc{" dim" if dim else ""}">{pages(6)}{c}<div class="center">{inner}</div></div>'


PC = [
    ('الكمبيوتر: القراءة والأدوات ظاهرة', pc()),
    ('الكمبيوتر: الفصول (نافذة في الوسط كما في الويب)', pc(chapters(), dim=True)),
    ('الكمبيوتر: إعدادات القارئ', pc(settings(), dim=True)),
    ('الكمبيوتر: الترجمة العربية', pc(translate(), dim=True)),
]

CSS = (HERE / 'reader.css').read_text()
html = f'''<!DOCTYPE html>
<html lang="ar" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>VANTARA — القارئ</title><style>{CSS}</style></head><body><main class="doc">
<h1>القارئ: نموذج 01 <em class="st">قيد المراجعة</em></h1>
<p>الترتيب كالأصل في reader.js. أبيض وأسود وصلب: الصفحة هي البطلة، والأدوات تظهر بلمسة وتختفي. الأزرار بأسمائها، والمجموعات بالأسماء، والشريط يمتلئ من اليمين. الأوراق تطلع من تحت بهدوء في الجوال، ونافذة في الوسط على الكمبيوتر كما يفعل الويب الآن.</p>
<h2>الجوال</h2>
<div class="grid">{"".join(f'<figure><figcaption>{t}</figcaption>{x}</figure>' for t, x in PH)}</div>
<h2>الكمبيوتر</h2>
<div class="gridpc">{"".join(f'<figure><figcaption>{t}</figcaption>{x}</figure>' for t, x in PC)}</div>
</main></body></html>'''
(HERE / 'index.html').write_text(html)
print('ok')
