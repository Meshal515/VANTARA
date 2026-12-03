"""نموذج الإعدادات الجديدة (للمراجعة، لا يمس التطبيق). الترتيب من AUDIT.ar.md.
التشغيل: python3 docs/brand/settings/build.py
"""
import sys
from pathlib import Path
HERE = Path(__file__).parent
sys.path.insert(0, str(HERE.parent / 'icons'))
from page import OLD, P  # noqa: E402


def ic(k, size=22):
    body = f'<path fill-rule="evenodd" fill="currentColor" d="{P[k]["d"]}"/>' if k in P else OLD[k][1]
    return f'<svg width="{size}" height="{size}" viewBox="0 0 24 24" aria-hidden="true">{body}</svg>'


CHEV = '<svg class="chev" width="18" height="18" viewBox="0 0 24 24" aria-hidden="true"><path d="M14.5 6 8.5 12l6 6" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>'
SEC = [('#4c8dff'), ('#a36bff'), ('#ff4d5e')]  # أمثلة لألوان يختارها المستخدم

# الفئات: (مفتاح، أيقونة، عنوان، سطر)
GROUPS = [
    ('تجربتك', [
        ('appearance', 'palette', 'المظهر', 'ألوان الأقسام وأنماط الصفحات'),
        ('alerts', 'bell', 'الإشعارات', 'الجوال وداخل التطبيق والأنواع'),
        ('playback', 'play', 'التشغيل والقراءة', 'الترجمة العربية وملفاتها'),
    ]),
    ('المحتوى', [
        ('addons', 'addons', 'الإضافات والمصادر', '12 إضافة من 3 مستودعات'),
        ('storage', 'download', 'التحميلات والتخزين', '4.2 GB من مساحة الجهاز'),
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

ALERTS = [
    ('على الجوال', [
        ('t', 'bell', 'إشعارات الجوال', 'تجيك والتطبيق مقفل', True),
        ('t', 'lock', 'المحتوى على شاشة القفل', 'مطفأ: «رسالة جديدة» بلا اسم ولا نص', False),
        ('r', 'sliders', 'إعدادات الجوال للإشعارات', 'الصوت والاهتزاز لكل نوع', None),
    ]),
    ('داخل التطبيق', [
        ('t', 'spark', 'التنبيهات المنبثقة', 'لحظة وصولها والتطبيق مفتوح', True),
    ]),
    ('الأنواع', [
        ('t', 'friends', 'رسائل المجلس', 'لما أحد يكتب في المجلس', True),
        ('t', 'bookmark', 'جديد المفضلة', 'فصل أو حلقة جديدة لعمل في مفضلتك', True),
        ('r', 'grid', 'باقي الأنواع', 'الترشيحات والدعوات والتفاعلات', 'الكل'),
    ]),
]


def row(key, icon, title, sub, on=False, extra=''):
    return (f'<button class="row{" on" if on else ""}" data-k="{key}">{ic(icon)}<span class="tx"><strong>{title}</strong><small>{sub}</small></span>'
            f'{extra}{CHEV}</button>')


def appearance_extra():
    return '<span class="dots">' + ''.join(f'<i style="--c:{c}"></i>' for c in SEC) + '</span>'


def cats(active=None):
    out = []
    for label, rows in GROUPS:
        out.append(f'<section class="grp">{f"<h3>{label}</h3>" if label else ""}<div class="card">' + ''.join(
            row(k, i, t, s, k == active, appearance_extra() if k == 'appearance' else '') for k, i, t, s in rows) + '</div></section>')
    return ''.join(out)


def head_block():
    return (f'<button class="acct"><span class="av">ح</span><span class="tx"><strong>حسابي</strong><small>الحساب والأمان</small></span>{CHEV}</button>'
            f'<label class="search">{ic("search", 20)}<input placeholder="ابحث في الإعدادات" aria-label="ابحث في الإعدادات"></label>')


def control(kind, val):
    if kind == 't':
        return f'<input class="sw" type="checkbox" role="switch"{" checked" if val else ""}>'
    return (f'<span class="val">{val}</span>' if val else '') + CHEV


def alert_group(label, rows):
    items = ''.join(f'<label class="row opt">{ic(i)}<span class="tx"><strong>{t}</strong><small>{s}</small></span>{control(kind, v)}</label>'
                    for kind, i, t, s, v in rows)
    return f'<section class="grp"><h3>{label}</h3><div class="card">{items}</div></section>'


def pane_alerts():
    return ''.join(alert_group(l, r) for l, r in ALERTS)


def preview():
    n = lambda where, title, text, t: (f'<div class="nt"><span class="nt-ic">V</span><span class="tx"><span class="nt-h"><b>VANTARA</b><i>{t}</i></span>'
                                     f'<strong>{title}</strong><small>{text}</small></span></div>')
    return ('<section class="grp"><h3>كيف يظهر</h3><div class="card pv">'
            '<div class="pv-col"><span class="pv-l">الجوال مفتوح</span>' + n('', 'صديقك في المجلس', 'الحلقة 8 نار، لا تفوتها', 'الآن') + '</div>'
            '<div class="pv-col"><span class="pv-l">شاشة القفل (المحتوى مطفأ)</span>' + n('', 'رسالة جديدة', 'افتح VANTARA لقراءتها', 'الآن') + '</div>'
            '</div></section>')


def desk_alerts():
    a, b, c = ALERTS
    return f'<div class="col">{alert_group(*a)}{alert_group(*b)}</div><div class="col">{preview()}{alert_group(*c)}</div>'



BACK = '<svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true"><path d="M9.5 6l6 6-6 6" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>'

phone_main = f'''<div class="phone"><div class="scr">
<header class="top"><h1>الإعدادات</h1></header>
{head_block()}
{cats()}
<p class="ver">VANTARA 0.3.0</p>
</div></div>'''

phone_alerts = f'''<div class="phone"><div class="scr">
<header class="top sub"><button class="back" aria-label="رجوع">{BACK}</button><h2>الإشعارات</h2></header>
{pane_alerts()}
</div></div>'''

desktop = f'''<div class="desk">
<aside class="nav">{head_block()}{cats('alerts')}</aside>
<main class="pane"><header class="ptop"><h1>الإشعارات</h1><p>ما يوصلك وأين يظهر. كل نوع يتحكم فيه وحده.</p></header>
<div class="cols">{desk_alerts()}</div></main>
</div>'''

html = f'''<!DOCTYPE html>
<html lang="ar" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>VANTARA — الإعدادات</title>
<style>
@font-face {{ font-family: 'Ref Arabic'; src: url('../../../apps/web/fonts/NotoSansArabic.var.woff2') format('woff2'); font-weight: 100 900; }}
@font-face {{ font-family: 'Ref Latin'; src: url('../../../apps/web/fonts/Inter-Latin.var.woff2') format('woff2'); font-weight: 100 900; }}
* {{ box-sizing: border-box; }}
body {{ margin: 0; background: #000; color: #f2f2f2; font: 15px/1.5 'Ref Arabic', 'Ref Latin', sans-serif; -webkit-font-smoothing: antialiased; }}
main.doc {{ padding: 40px 32px 72px; max-width: 1560px; margin: 0 auto; }}
.doc > h1 {{ font-size: 28px; margin: 0 0 4px; }} .doc > h2 {{ font-size: 19px; margin: 44px 0 14px; color: #cfcfcf; }}
.doc > p {{ color: #8a8a8a; margin: 0; max-width: 90ch; }}
.phones {{ display: flex; gap: 28px; flex-wrap: wrap; }}
button {{ all: unset; box-sizing: border-box; cursor: pointer; }}

/* ═══ الجوال ═══ */
.phone {{ width: 390px; height: 844px; border: 1px solid #1f1f1f; border-radius: 34px; overflow: hidden; background: #000; }}
.scr {{ height: 100%; overflow-y: auto; padding: 0 16px 28px; scrollbar-width: none; }}
.top {{ padding: 54px 4px 18px; }} .top h1 {{ font-size: 30px; font-weight: 800; margin: 0; letter-spacing: -.2px; }}
.top.sub {{ display: flex; align-items: center; gap: 6px; padding: 54px 0 12px; }} .top.sub h2 {{ font-size: 22px; font-weight: 800; margin: 0; }}
.back {{ display: grid; place-items: center; width: 40px; height: 40px; border-radius: 12px; color: #f2f2f2; }}

.acct {{ display: flex; align-items: center; gap: 14px; width: 100%; padding: 14px 16px; background: #0f0f0f; border-radius: 20px; }}
.av {{ width: 52px; height: 52px; border-radius: 50%; background: #f2f2f2; color: #0a0a0a; display: grid; place-items: center; font-size: 22px; font-weight: 800; flex: none; }}
.acct .tx strong {{ font-size: 18px; }}
.search {{ display: flex; align-items: center; gap: 10px; height: 46px; margin: 12px 0 6px; padding: 0 14px; background: #0f0f0f; border-radius: 14px; color: #6f6f6f; }}
.search input {{ all: unset; flex: 1; color: #f2f2f2; font-size: 15px; }} .search input::placeholder {{ color: #6f6f6f; }}

.grp {{ margin-top: 22px; }} .grp h3 {{ margin: 0 6px 8px; font-size: 13px; font-weight: 600; color: #7a7a7a; }}
.card {{ background: #0f0f0f; border-radius: 20px; overflow: hidden; }}
.row {{ display: flex; align-items: center; gap: 14px; width: 100%; min-height: 64px; padding: 10px 16px; position: relative; color: #f2f2f2; }}
.row + .row::before {{ content: ''; position: absolute; top: 0; inset-inline: 52px 16px; height: 1px; background: #1a1a1a; }}
.row > svg:first-child {{ flex: none; color: #f2f2f2; }}
.tx {{ display: flex; flex-direction: column; min-width: 0; flex: 1; }}
.tx strong {{ font-size: 16px; font-weight: 700; }} .tx small {{ font-size: 13px; color: #7a7a7a; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }}
.chev {{ color: #4a4a4a; flex: none; }}
.val {{ color: #8a8a8a; font-size: 14px; }}
.dots {{ display: flex; gap: 4px; }} .dots i {{ width: 10px; height: 10px; border-radius: 50%; background: var(--c); }}
.row:hover {{ background: #141414; }}
.ver {{ text-align: center; color: #4a4a4a; font-size: 13px; margin: 26px 0 0; }}

.sw {{ appearance: none; flex: none; width: 46px; height: 28px; border-radius: 14px; background: #2a2a2a; position: relative; cursor: pointer; transition: background .2s; margin: 0; }}
.sw::after {{ content: ''; position: absolute; top: 3px; inset-inline-start: 3px; width: 22px; height: 22px; border-radius: 50%; background: #8a8a8a; transition: inset-inline-start .25s cubic-bezier(.22,1,.36,1), background .2s; }}
.sw:checked {{ background: #f2f2f2; }} .sw:checked::after {{ inset-inline-start: 21px; background: #0a0a0a; }}
.opt {{ cursor: pointer; }}

/* ═══ الكمبيوتر ═══ */
.desk {{ display: grid; grid-template-columns: 340px 1fr; height: 860px; border: 1px solid #1c1c1c; border-radius: 22px; overflow: hidden; background: #000; }}
.desk .nav {{ background: #0a0a0a; border-inline-start: 1px solid #161616; padding: 22px 16px; overflow-y: auto; scrollbar-width: none; }}
.desk .nav .card {{ background: transparent; border-radius: 0; }}
.desk .nav .row {{ min-height: 52px; border-radius: 12px; padding: 8px 12px; }} .desk .nav .row + .row::before {{ display: none; }}
.desk .nav .row small {{ display: none; }} .desk .nav .row .chev {{ display: none; }}
.desk .nav .row > svg:first-child {{ color: #8a8a8a; }} .desk .nav .row strong {{ font-weight: 600; color: #bdbdbd; font-size: 15px; }}
.desk .nav .row.on {{ background: #171717; }} .desk .nav .row.on > svg:first-child, .desk .nav .row.on strong {{ color: #fff; }}
.desk .nav .grp {{ margin-top: 16px; }} .desk .nav .grp h3 {{ margin: 0 12px 4px; }}
.desk .nav .acct {{ background: #121212; }}
.desk .pane {{ padding: 36px 44px; overflow-y: auto; }}
.ptop h1 {{ font-size: 30px; font-weight: 800; margin: 0; }} .ptop p {{ color: #7a7a7a; margin: 6px 0 4px; }}
.cols {{ display: grid; grid-template-columns: 1fr 1fr; gap: 0 24px; align-items: start; }}
.pv {{ display: grid; grid-template-columns: 1fr 1fr; gap: 14px; padding: 16px; }}
.pv-l {{ display: block; font-size: 12.5px; color: #6f6f6f; margin-bottom: 8px; }}
.nt {{ display: flex; gap: 10px; align-items: flex-start; background: #1a1a1a; border-radius: 16px; padding: 12px; }}
.nt-ic {{ width: 34px; height: 34px; border-radius: 10px; background: #f2f2f2; color: #0a0a0a; display: grid; place-items: center; font: 800 16px 'Ref Latin', sans-serif; flex: none; }}
.nt-h {{ display: flex; justify-content: space-between; font-size: 11.5px; color: #8a8a8a; }} .nt-h b {{ font: 600 11px 'Ref Latin', sans-serif; letter-spacing: .4px; }} .nt-h i {{ font-style: normal; }}
.nt strong {{ font-size: 14px; }} .nt small {{ font-size: 13px; color: #9a9a9a; white-space: normal; }}
</style></head><body><main class="doc">
<h1>الإعدادات: نموذج 01</h1>
<p>الترتيب من المراجعة: تجربتك، المحتوى، أنت، ثم المساعدة والمتقدم. أبيض وأسود فقط. اللون الوحيد نقاط ألوان الأقسام في صف المظهر، لأنها هي الإعداد نفسه. الأرقام في الأسطر الفرعية أمثلة.</p>
<h2>الجوال: الرئيسية وصفحة فئة</h2>
<div class="phones">{phone_main}{phone_alerts}</div>
<h2>الكمبيوتر: الفئات عمود ثابت، والمحتوى بأعمدة تملأ العرض</h2>
{desktop}
</main></body></html>'''
(HERE / 'index.html').write_text(html)
print('ok')
