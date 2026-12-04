"""نموذج «المظهر» الجديد ومنتقي نمط صفحة العمل بمعاينة حية (للمراجعة، لا يمس التطبيق).
المعاينة في التطبيق هي صفحة العمل الحقيقية لعمل تجريبي مدمج. هنا مكانها هيكل رمادي يتمرر فقط.
التشغيل: python3 docs/brand/appearance/build.py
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
BACK = '<svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true"><path d="M9.5 6l6 6-6 6" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>'
TICK = '<svg width="13" height="13" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.2 4.2L19 7" fill="none" stroke="currentColor" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round"/></svg>'

SECTIONS = [('anime', 'أنمي', '#4c8dff'), ('manga', 'مانجا', '#a36bff'), ('cinema', 'سينما', '#ff4d5e')]
# أسماء جديدة مقترحة: كلمة واحدة بلا وصف. المعرّفات كما هي في appearance.js
NAMES = {
    'anime': [('core', 'مركزي'), ('platform', 'مرافق'), ('card', 'مائل'), ('screen', 'شاشة'), ('episode', 'متابعة')],
    'manga': [('page', 'كلاسيك'), ('gallery', 'معرض'), ('profile', 'بانوراما'), ('resume', 'استكمال'), ('webtoon', 'طولي')],
    'cinema': [('current', 'أساسي'), ('premiere', 'عرض أول'), ('poster', 'ملصق'), ('marquee', 'عريض'), ('series', 'مواسم')],
}
OLDNAMES = {
    'core': 'المحور', 'platform': 'المنصة', 'card': 'البطاقة الطائرة', 'screen': 'شاشة السينما', 'episode': 'الحلقة أولًا',
    'page': 'كلاسيكي', 'gallery': 'المعرض', 'profile': 'الملف', 'resume': 'من حيث وقفت', 'webtoon': 'ويبتوني',
    'current': 'الأساسي', 'premiere': 'العرض الأول', 'poster': 'الملصق', 'marquee': 'الشريط العريض', 'series': 'المسلسل أولًا',
}


def gs(on=0):
    return '<div class="gs" role="radiogroup" aria-label="القسم">' + ''.join(
        f'<button class="{"on" if i == on else ""}" style="--c:{c}">{ic(k, 20)}<span>{t}</span></button>' for i, (k, t, c) in enumerate(SECTIONS)) + '</div>'


def skeleton(wide=False):
    """مكان صفحة العمل الحية: هيكل رمادي طويل يتمرر، والضغط فيه معطّل."""
    eps = ''.join('<div class="sk-ep"><i></i><span><b></b><b class="s"></b></span></div>' for _ in range(10))
    cast = ''.join('<i></i>' for _ in range(6 if wide else 4))
    return (f'<div class="live{" wide" if wide else ""}" data-live><div class="sk">'
            '<div class="sk-hero"><i class="sk-cover"></i></div>'
            '<b class="sk-t"></b><b class="sk-m"></b><b class="sk-btn"></b><b class="sk-p"></b><b class="sk-p"></b><b class="sk-p s"></b>'
            f'<b class="sk-h"></b>{eps}<b class="sk-h"></b><div class="sk-cast">{cast}</div></div>'
            '<span class="live-tag">صفحة العمل الحقيقية هنا، حية، للعمل التجريبي</span></div>')


def chips(section='anime', unified=False):
    out = []
    for i, (sid, name) in enumerate(NAMES[section]):
        on = (i == 0) and not unified
        lock = f'<span class="lk">{ic("lock", 13)}</span>' if unified else ''
        out.append(f'<button class="pchip{" on" if on else ""}{" locked" if unified else ""}" data-id="{sid}">'
                   f'<span class="tk">{TICK}</span>{name}{lock}</button>')
    out.append(f'<button class="pchip uni{" on" if unified else ""}" data-id="unified"><span class="tk">{TICK}</span>موحّد</button>')
    return f'<div class="chips"{" data-end" if unified else ""} role="radiogroup" aria-label="النمط">' + ''.join(out) + '</div>'


def phone_patterns(unified=False, toast=False):
    note = ('<div class="toast"><span class="tx"><strong>النمط الموحد مفعّل</strong><small>أطفئه لتختار نمطًا خاصًا لكل قسم</small></span>'
            '<input class="sw" type="checkbox" role="switch" checked aria-label="النمط الموحد"></div>') if toast else ''
    return (f'<figure class="phone pat"><header class="bar"><button class="back">{BACK}</button><h2>صفحة العمل</h2></header>{gs()}'
            f'<div class="stage">{skeleton()}{note}</div>{chips(unified=unified)}</figure>')


def desk_patterns():
    rows = ''.join(f'<button class="prow{" on" if i == 0 else ""}"><span class="tx"><strong>{n}</strong></span><span class="tk">{TICK}</span></button>'
                   for i, (_, n) in enumerate(NAMES['anime']))
    uni = ('<div class="uni-box"><button class="prow"><span class="tx"><strong>موحّد</strong></span><span class="tk">' + TICK + '</span></button>'
           '<label class="row opt"><span class="tx"><strong>النمط الموحد</strong><small>صفحة واحدة الشكل للأقسام الثلاثة، وتقفل البقية</small></span>'
           '<input class="sw" type="checkbox" role="switch" aria-label="النمط الموحد"></label></div>')
    return (f'<div class="dpat"><aside class="dside"><header class="ptop"><h1>صفحة العمل</h1></header>{gs()}'
            f'<div class="plist">{rows}</div>{uni}</aside><div class="dstage">{skeleton(wide=True)}</div></div>')


HUB = [
    ('الأقسام', [('palette', 'صفحة العمل', 'مركزي', 'pat'), ('palette', 'لون القسم', 'أزرق', 'color')]),
    ('الشاشة', [('t', 'الخلفية الداكنة الصريحة', 'أسود كامل يوفّر الطاقة على OLED', True),
                ('t', 'التأثير الزجاجي (تجريبي)', 'قيد التطوير وفيه مشاكل معروفة', False)]),
    ('العرض', [('t', 'توحيد المحتوى', 'رئيسية ومكتبة وبحث واحد لكل أعمالك', False)]),
]


def phone_hub():
    sec = (f'<section class="grp"><h3>لكل قسم</h3><div class="card look">{gs()}'
           f'<button class="row"><span class="tx"><strong>صفحة العمل</strong></span><span class="val">مركزي</span>{CHEV}</button>'
           f'<button class="row"><span class="tx"><strong>لون القسم</strong></span><i class="dot" style="--c:#4c8dff"></i><span class="val">أزرق</span>{CHEV}</button>'
           '</div></section>')
    t = lambda title, sub, on: (f'<label class="row opt"><span class="tx"><strong>{title}</strong><small>{sub}</small></span>'
                                f'<input class="sw" type="checkbox" role="switch"{" checked" if on else ""} aria-label="{title}"></label>')
    screen = ('<section class="grp"><h3>الشاشة</h3><div class="card">' + t('الخلفية الداكنة الصريحة', 'أسود كامل يوفّر الطاقة على OLED', True)
              + t('التأثير الزجاجي (تجريبي)', 'قيد التطوير وفيه مشاكل معروفة', False) + '</div></section>')
    view = ('<section class="grp"><h3>العرض</h3><div class="card">' + t('توحيد المحتوى', 'رئيسية ومكتبة وبحث واحد لكل أعمالك', False)
            + f'<button class="row"><span class="tx"><strong>الموحّد</strong><small>لون الواجهة حين توحّد المحتوى</small></span><i class="dot" style="--c:#e6e6ec"></i><span class="val">أبيض</span>{CHEV}</button>'
            + '</div></section>')
    return (f'<figure class="phone"><div class="scr"><header class="top sub"><button class="back">{BACK}</button><h2>المظهر</h2></header>'
            f'{sec}{screen}{view}</div></figure>')


SEC_AR = {k: t for k, t, _ in SECTIONS}
names_table = ''.join(f'<tr><th>{SEC_AR[s]}</th>' + ''.join(f'<td><b>{n}</b><small>{OLDNAMES[i]}</small></td>' for i, n in NAMES[s]) + '</tr>' for s in NAMES)

CSS = (HERE.parent / 'settings' / 'style.css').read_text() + (HERE / 'extra.css').read_text()
html = f'''<!DOCTYPE html>
<html lang="ar" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>VANTARA — المظهر وصفحة العمل</title><style>{CSS}</style></head><body><main class="doc">
<h1>المظهر: نموذج 01</h1>
<p>المظهر صار ثلاث مجموعات متوازنة: لكل قسم (صفحة العمل ولونه)، والشاشة، والعرض. منتقي صفحة العمل شاشة واحدة: معاينة حية للعمل التجريبي، وتحتها ستة أنماط بأسماء قصيرة بلا وصف. المعاينة تتمرر ولا تُضغط.</p>
<h2>الجوال: المظهر، ثم صفحة العمل، ثم الموحّد مفعّل</h2>
<div class="phones">{phone_hub()}{phone_patterns()}{phone_patterns(unified=True, toast=True)}</div>
<h2>الكمبيوتر: المعاينة بتخطيط الكمبيوتر نفسه وتملأ المساحة</h2>
{desk_patterns()}
<h2>الأسماء المقترحة (تحت كل اسم الاسم الحالي)</h2>
<table class="names">{names_table}</table>
</main>
<script>
document.querySelectorAll('.gs').forEach(g => g.querySelectorAll('button').forEach(b => b.addEventListener('click', () => {{
  if (b.classList.contains('on')) return;
  g.querySelectorAll('button').forEach(x => {{ x.classList.toggle('on', x === b); x.classList.remove('pop'); }});
  void b.offsetWidth; b.classList.add('pop');
}})));
document.querySelectorAll('.chips[data-end]').forEach(c => c.scrollLeft = -c.scrollWidth);
// اختيار نمط: علامة صح، والمعاينة تتلاشى للنمط الجديد وترجع لأعلى الصفحة
function swap(scope, pick) {{
  const live = scope.querySelector('[data-live]');
  live.classList.add('out');
  setTimeout(() => {{ pick(); live.scrollTop = 0; live.classList.remove('out'); }}, 180);
}}
document.querySelectorAll('.chips').forEach(c => c.addEventListener('click', e => {{
  const b = e.target.closest('.pchip'); if (!b || b.classList.contains('on')) return;
  if (b.classList.contains('locked')) {{ c.parentElement.querySelector('.toast')?.classList.add('shake'); setTimeout(() => c.parentElement.querySelector('.toast')?.classList.remove('shake'), 400); return; }}
  swap(c.parentElement, () => c.querySelectorAll('.pchip').forEach(x => x.classList.toggle('on', x === b)));
}}));
document.querySelectorAll('.dpat').forEach(d => d.addEventListener('click', e => {{
  const b = e.target.closest('.prow'); if (!b || b.classList.contains('on')) return;
  swap(d, () => d.querySelectorAll('.prow').forEach(x => x.classList.toggle('on', x === b)));
}}));
</script></body></html>'''
(HERE / 'index.html').write_text(html)
print('ok')
