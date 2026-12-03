"""نموذج الشريط الجانبي الجديد (للمراجعة، لا يمس التطبيق).
يولّد index.html من أيقونات docs/brand/icons. التشغيل: python3 docs/brand/sidebar/build.py
"""
import json, sys
from pathlib import Path
HERE = Path(__file__).parent
sys.path.insert(0, str(HERE.parent / 'icons'))
from page import OLD, P  # noqa: E402  أيقونات الدفعة 03 والمعتمد قبلها

DISCOVER = ('اكتشف', '<path fill-rule="evenodd" fill="currentColor" d="M12 2.4a9.6 9.6 0 1 1 0 19.2 9.6 9.6 0 0 1 0-19.2Zm3.4 6.2-4.6 2.2-2.2 4.6 4.6-2.2Z"/>')


def ic(k, size=20):
    if k == 'discover':
        body = DISCOVER[1]
    elif k in P:
        body = f'<path fill-rule="evenodd" fill="currentColor" d="{P[k]["d"]}"/>'
    else:
        body = OLD[k][1]
    return f'<svg width="{size}" height="{size}" viewBox="0 0 24 24" aria-hidden="true">{body}</svg>'


# ألوان الأقسام مثال: في التطبيق هي ما يختاره المستخدم لكل قسم في المظهر
SECTIONS = [('anime', 'أنمي', '#4c8dff'), ('manga', 'مانجا', '#a36bff'), ('cinema', 'سينما', '#ff4d5e')]
GROUPS = [
    ('', [('home', 'الرئيسية', None), ('library', 'مكتبتي', None), ('discover', 'اكتشف', None), ('download', 'التحميلات', '3')]),
    ('الاجتماع', [('friends', 'الأصدقاء', None), ('majlis', 'المجلس', None), ('bell', 'الإشعارات', '12'), ('spark', 'التوصيات', None)]),
    ('قوائمي', [('heart', 'المفضلة', None), ('clock', 'شاهد لاحقًا', None), ('history', 'آخر المشاهدات', None), ('chart', 'إحصائيات المتابعة', None)]),
]
CONT = [('الحلقة 7', '12 د متبقية', .62), ('الحلقة 19', '4 د متبقية', .88), ('الحلقة 2', 'بدأت للتو', .12)]


def seg(compact=False, on=0, cls=''):
    return f'<div class="seg{" v" if compact else ""}{" " + cls if cls else ""}" role="radiogroup" aria-label="الأقسام" style="--i:{on};--sc:{SECTIONS[on][2]}">' + ''.join(
        f'<button class="{"on" if i == on else ""}" role="radio" aria-checked="{str(i == on).lower()}" title="{t}" style="--c:{c}">{ic(k, 18)}{"" if compact else f"<span>{t}</span>"}</button>'
        for i, (k, t, c) in enumerate(SECTIONS)) + '</div>'


def grow(compact=False, on=0):
    """التحديد ج: القسم المختار يتمدد ويظهر اسمه، والباقي أيقونة ملونة بلا اسم. لا مؤشر ولا خلفية."""
    return f'<div class="gs{" v" if compact else ""}" role="radiogroup" aria-label="الأقسام">' + ''.join(
        f'<button class="{"on" if i == on else ""}" role="radio" aria-checked="{str(i == on).lower()}" aria-label="{t}" data-tip="{t}" style="--c:{c}">'
        f'{ic(k, 20)}<b class="lw"><span>{t}</span></b></button>'
        for i, (k, t, c) in enumerate(SECTIONS)) + '</div>'


def item(k, t, badge, active=False, compact=False):
    icon = '<span class="room">م</span>' if k == 'majlis' else ic(k)
    b = f'<em>{badge}</em>' if badge else ''
    if compact:
        return f'<a class="it{" on" if active else ""}" title="{t}">{icon}{"<i></i>" if badge else ""}</a>'
    return f'<a class="it{" on" if active else ""}">{icon}<span>{t}</span>{b}</a>'


def sidebar(compact=False, phone=False):
    head = ('<div class="brand"><img class="mark" src="../logo/vantara-F-white/vantara-F-white-mark.svg" alt="">'
            + ('' if compact else '<img class="word" src="../wordmark/vantara-wordmark-en.svg" alt="VANTARA">')
            + ('' if compact else f'<button class="ghost" title="{"إغلاق" if phone else "اطوِ الشريط"}">{ic("menu", 18)}</button>') + '</div>')
    groups = ''
    for gi, (label, items) in enumerate(GROUPS):
        lab = '' if (compact or not label) else f'<div class="lab">{label}</div>'
        groups += f'<div class="grp">{lab}' + ''.join(item(k, t, b, active=(gi == 0 and i == 0), compact=compact) for i, (k, t, b) in enumerate(items)) + '</div>'
    cont = '' if compact else ('<div class="grp"><div class="lab">تابع المشاهدة</div>' + ''.join(
        f'<a class="cw"><span class="cv"></span><span class="tx"><b>عمل للتجربة {i + 1}</b><small>{e} · {m}</small><i style="--p:{p}"></i></span></a>'
        for i, (e, m, p) in enumerate(CONT)) + '</div>')
    foot = (f'<div class="foot">' + item('addons', 'الإضافات', None, compact=compact) + item('sliders', 'الإعدادات', None, compact=compact)
            + ('<a class="me"><span class="av">ح</span></a>' if compact else
               f'<a class="me"><span class="av">ح</span><span class="tx"><b>حسابي</b><small>ملفك الشخصي</small></span><button class="ghost" title="تبديل الحساب">{ic("user", 18)}</button></a>')
            + '</div>')
    return f'<aside class="sb{" compact" if compact else ""}{" phone" if phone else ""}">{head}{grow(compact)}<nav class="scroll">{groups}</nav>{foot}</aside>'


def content(cols=6, n=12):
    cards = ''.join('<div class="card"><span></span><b></b><small></small></div>' for _ in range(n))
    return (f'<section class="main"><div class="top"><div class="search">{ic("search", 18)}<span>ابحث في كل المصادر</span></div>'
            f'<button class="ghost">{ic("bell", 20)}</button></div><h3>رائج الآن</h3><div class="cards" style="--cols:{cols}">{cards}</div></section>')


CSS = '''
@font-face { font-family: 'Ref Arabic'; src: url('../../../apps/web/fonts/NotoSansArabic.var.woff2') format('woff2'); font-weight: 100 900; }
@font-face { font-family: 'Ref Latin'; src: url('../../../apps/web/fonts/Inter-Latin.var.woff2') format('woff2'); font-weight: 100 900; }
* { box-sizing: border-box; }
body { margin: 0; background: #000; color: #ededed; font: 15px/1.6 'Ref Arabic', 'Ref Latin', sans-serif; }
main.doc { max-width: 1520px; margin: 0 auto; padding: 44px 32px 72px; }
h1 { font-size: 28px; margin: 0 0 4px; } h2 { font-size: 19px; margin: 40px 0 4px; }
.sub { color: #9a9a9a; margin: 0 0 16px; max-width: 92ch; }
.screen { border: 1px solid #1f1f1f; border-radius: 18px; overflow: hidden; display: flex; background: #000; }
.desk { height: 900px; } .row { display: flex; gap: 28px; align-items: flex-start; flex-wrap: wrap; }
.phoneframe { width: 390px; height: 844px; border-radius: 36px; border: 1px solid #262626; position: relative; overflow: hidden; background: #000; }
.phoneframe .dim { position: absolute; inset: 0; background: rgba(0,0,0,.55); }
.phoneframe .sb { position: absolute; inset: 0 0 0 auto; width: 326px; height: 100%; border-radius: 0 0 0 28px; }

/* ═══ الشريط ═══ */
.sb { width: 272px; flex: none; background: #0a0a0a; border-inline-start: 1px solid #171717; display: flex; flex-direction: column; padding: 18px 14px 14px; gap: 14px; height: 100%; }
.brand { display: flex; align-items: center; gap: 10px; padding: 2px 6px 4px; }
.brand .mark { width: 30px; height: 30px; } .brand .word { height: 13px; margin-inline-end: auto; }
.ghost { all: unset; display: grid; place-items: center; width: 34px; height: 34px; border-radius: 10px; color: #8a8a8a; cursor: pointer; }
.ghost:hover { background: #161616; color: #f2f2f2; }
/* مفتاح الأقسام: بلا صندوق ولا توهج. الخط تحت القسم المختار هو التحديد الوحيد، ينزلق بلون القسم */
.seg { --n: 3; position: relative; display: grid; grid-template-columns: repeat(3, 1fr); padding: 0 0 2px; border-bottom: 1px solid #1a1a1a; }
.seg::before { content: ''; position: absolute; bottom: -1px; height: 2px; width: calc(100% / var(--n) - 28px);
  inset-inline-start: calc(14px + var(--i) * 100% / var(--n)); border-radius: 2px; background: var(--sc);
  transition: inset-inline-start .32s cubic-bezier(.2,.8,.2,1), background .32s; }
.seg button { all: unset; display: flex; align-items: center; justify-content: center; gap: 7px; height: 40px; color: #6f6f6f; font-size: 13.5px; font-weight: 600; cursor: pointer; transition: color .2s; }
.seg button svg { color: var(--c); }
.seg button:hover { color: #cfcfcf; }
.seg button:focus-visible { outline: 2px solid var(--c); outline-offset: 2px; border-radius: 8px; }
.seg .on { color: #fff; }
/* بديل: قطعة مسطحة محايدة تنزلق، بلا ظل */
.seg.flat { background: #121212; border: 0; border-radius: 12px; padding: 3px; }
.seg.flat::before { top: 3px; bottom: 3px; height: auto; width: calc((100% - 6px) / var(--n)); inset-inline-start: calc(3px + var(--i) * (100% - 6px) / var(--n)); border-radius: 9px; background: #232323; }
.seg.flat button { position: relative; height: 34px; }
@media (prefers-reduced-motion: reduce) { .seg::before { transition: none; } }
.scroll { flex: 1; overflow: hidden; display: flex; flex-direction: column; gap: 14px; margin-inline: -2px; }
.grp { display: flex; flex-direction: column; gap: 2px; }
.lab { font-size: 12px; color: #636363; font-weight: 600; padding: 0 12px 4px; }
.it { display: flex; align-items: center; gap: 12px; height: 40px; padding: 0 12px; border-radius: 12px; color: #a3a3a3; font-size: 14.5px; font-weight: 500; cursor: pointer; position: relative; }
.it:hover { background: #141414; color: #f2f2f2; }
.it.on { background: #1a1a1a; color: #fff; }
.it em { margin-inline-start: auto; font: 600 11.5px 'Ref Latin'; font-style: normal; background: #f2f2f2; color: #0a0a0a; border-radius: 99px; padding: 1px 7px; }
.room { width: 20px; height: 20px; border-radius: 6px; background: #2a2a2a; color: #f2f2f2; display: grid; place-items: center; font-size: 11px; font-weight: 700; }
.cw { display: flex; gap: 10px; align-items: center; padding: 6px 10px; border-radius: 12px; cursor: pointer; }
.cw:hover { background: #141414; }
.cv { width: 30px; height: 42px; border-radius: 7px; flex: none; background: linear-gradient(160deg, #3a3a3a, #161616); }
.cw .tx { display: flex; flex-direction: column; min-width: 0; flex: 1; }
.cw b { font-size: 13px; font-weight: 600; color: #e6e6e6; } .cw small { font-size: 11.5px; color: #7a7a7a; }
.cw i { display: block; height: 3px; border-radius: 3px; background: #262626; margin-top: 5px; position: relative; overflow: hidden; }
.cw i::after { content: ''; position: absolute; inset: 0 0 0 auto; width: calc(var(--p) * 100%); background: #f2f2f2; border-radius: 3px; }
.foot { border-top: 1px solid #171717; padding-top: 10px; display: flex; flex-direction: column; gap: 2px; }
.me { display: flex; align-items: center; gap: 10px; padding: 8px 8px 4px; border-radius: 12px; margin-top: 6px; }
.av { width: 36px; height: 36px; border-radius: 50%; background: #f2f2f2; color: #0a0a0a; display: grid; place-items: center; font-weight: 800; flex: none; }
.me .tx { display: flex; flex-direction: column; line-height: 1.3; margin-inline-end: auto; } .me b { font-size: 14px; } .me small { color: #7a7a7a; font-size: 12px; }

/* الجوال: كل البنود ظاهرة حتى إحصائيات المتابعة */
.sb.phone { gap: 10px; } .sb.phone .it { height: 36px; } .sb.phone .scroll { gap: 8px; } .sb.phone .me { margin-top: 2px; }

/* ═══ (ج) التمدد ═══ */
.gs { display: flex; gap: 0; align-items: center; margin-inline: 1px; }
.gs .on { order: -1; margin-inline-end: auto; cursor: default; }
.gs button { all: unset; position: relative; flex: none; min-width: 38px; padding-inline: 9px; height: 40px; box-sizing: border-box; display: flex; align-items: center; justify-content: flex-start;
  border-radius: 12px; cursor: pointer; color: #fff; font-size: 14.5px; font-weight: 700;
  transition: background-color .2s; }
.gs button svg { flex: none; color: var(--c); }
.gs .lw { display: grid; grid-template-columns: 0fr; }
.gs .lw span { overflow: hidden; white-space: nowrap; min-width: 0; padding-inline-start: 0; opacity: 0; transition: opacity .12s; }
.gs .on .lw { grid-template-columns: 1fr; }
.gs .on .lw span { opacity: 1; padding-inline-start: 9px; font-size: 15px; transition: opacity .24s .1s; }
.gs button:not(.on):hover { background: #141414; }
.gs button:focus-visible { outline: 2px solid var(--c); outline-offset: 1px; }
.gs button:not(.on)[data-tip]:hover::after { content: attr(data-tip); position: absolute; top: calc(100% + 6px); left: 50%; transform: translateX(-50%); background: #1c1c1c; color: #eee; font-size: 12px; font-weight: 600; padding: 4px 9px; border-radius: 7px; white-space: nowrap; pointer-events: none; z-index: 5; }
.film .gs button, .film .gs .lw, .film .gs span { transition: none !important; }
.film .gs span { padding-inline-start: 9px; }
.gs.v { flex-direction: column; } .gs.v .lw { display: none; } .gs.v button { flex: none; width: 48px; height: 44px; justify-content: center; padding: 0; }
.gs.v .on { margin: 0 0 6px; } .gs.v .on::before { content: ''; position: absolute; bottom: -4px; inset-inline: 12px; height: 1px; background: #262626; }
.gs.v button:not(.on)[data-tip]:hover::after { top: 50%; left: auto; right: calc(100% + 8px); transform: translateY(-50%); }
@media (prefers-reduced-motion: reduce) { .gs button, .gs .lw, .gs .lw span { transition: none !important; } }
/* مطوي */
.sb.compact { width: 76px; padding: 18px 10px 14px; align-items: center; }
.sb.compact .brand { padding: 2px 0 4px; }
.seg.v { grid-template-columns: 1fr; width: 52px; }
.seg.v { border-bottom: 0; border-inline-start: 1px solid #1a1a1a; padding: 0; }
.seg.v::before { width: 2px; height: calc(100% / var(--n) - 20px); bottom: auto; inset-inline-start: -1px; top: calc(10px + var(--i) * 100% / var(--n)); transition: top .32s cubic-bezier(.2,.8,.2,1), background .32s; }
.seg.v button { height: 42px; }
.sb.compact .it { width: 52px; justify-content: center; padding: 0; height: 44px; }
.sb.compact .it i { position: absolute; top: 9px; inset-inline-start: 13px; width: 7px; height: 7px; border-radius: 50%; background: #f2f2f2; box-shadow: 0 0 0 2px #0a0a0a; }
.sb.compact .lab { display: none; } .sb.compact .grp + .grp { border-top: 1px solid #171717; padding-top: 10px; }
.sb.compact .foot { align-items: center; } .sb.compact .me { padding: 8px 0 0; }

/* المحتوى (حشو محايد) */
.main { flex: 1; padding: 22px 34px; min-width: 0; }
.top { display: flex; justify-content: space-between; align-items: center; }
.search { display: flex; gap: 10px; align-items: center; width: 360px; height: 42px; border-radius: 14px; background: #101010; border: 1px solid #1c1c1c; padding: 0 14px; color: #777; font-size: 14px; }
.main h3 { font-size: 20px; margin: 26px 0 14px; }
.cards { display: grid; grid-template-columns: repeat(var(--cols), 1fr); gap: 16px; }
.card span { display: block; aspect-ratio: 2/3; border-radius: 14px; background: linear-gradient(165deg, #262626, #121212); }
.card b { display: block; height: 10px; width: 75%; background: #1f1f1f; border-radius: 5px; margin-top: 10px; }
.card small { display: block; height: 8px; width: 40%; background: #171717; border-radius: 5px; margin-top: 7px; }
'''

html = f'''<!DOCTYPE html>
<html lang="ar" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>VANTARA — الشريط الجانبي: نموذج 01</title><style>{CSS}</style></head><body><main class="doc">
<h1>الشريط الجانبي: نموذج 01</h1>
<p class="sub">إعادة بناء شاملة بأيقونات العائلة الجديدة وبلا أي بنفسجي. الأقسام الثلاثة مفتاح واحد في الأعلى (أنمي · مانجا · سينما) بأيقوناتها، والقسم النشط أبيض ممتلئ. والإضافات والإعدادات والحساب ثابتة في الأسفل. المحتوى حشو محايد للمقاس فقط.</p>

<h2>الكمبيوتر</h2>
<div class="screen desk">{sidebar()}{content()}</div>

<h2>(ج) القسم المختار عنوان في البداية، والقسمان الآخران أيقونتان في النهاية</h2>
<div class="row" style="gap:16px">{''.join(f'<div class="sb" style="height:auto;width:300px;border:1px solid #1c1c1c;border-radius:16px">{grow(on=i)}</div>' for i in range(3))}</div>
<h2>(ب) الكبسولة: للمجموعات النصية بلا أيقونات</h2>
<div class="row" style="gap:16px">{''.join(f'<div class="sb" style="height:auto;width:300px;border:1px solid #1c1c1c;border-radius:16px">{seg(on=i, cls="flat")}</div>' for i in range(3))}</div>

<h2>مطوي (أيقونات فقط) والجوال</h2>
<div class="row">
  <div class="screen desk" style="width:760px">{sidebar(compact=True)}{content(cols=3, n=6)}</div>
  <div class="phoneframe">{content(cols=2, n=4)}<div class="dim"></div>{sidebar(phone=True)}</div>
</div>
</main><script>
// FLIP مرة واحدة عند الضغط (ليست حركة تمرير): القسم الجديد ينتقل إلى البداية والقديم إلى النهاية
const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
document.querySelectorAll('.gs').forEach(g => g.querySelectorAll('button').forEach(b => b.addEventListener('click', () => {{
  if (b.classList.contains('on')) return;
  const all = [...g.querySelectorAll('button')], before = new Map(all.map(x => [x, x.getBoundingClientRect()]));
  all.forEach(x => {{ x.classList.toggle('on', x === b); x.setAttribute('aria-checked', x === b); }});
  if (reduce) return;
  all.forEach(x => {{
    const a = before.get(x), n = x.getBoundingClientRect(), dx = a.left - n.left, dy = a.top - n.top;
    if (dx || dy) x.animate([{{ transform: `translate(${{dx}}px, ${{dy}}px)` }}, {{ transform: 'none' }}], {{ duration: 380, easing: 'cubic-bezier(.22,1,.36,1)' }});
  }});
}})));
document.querySelectorAll('.seg').forEach(g => g.querySelectorAll('button').forEach((b, i) => b.addEventListener('click', () => {{
  g.querySelectorAll('button').forEach(x => {{ x.classList.toggle('on', x === b); x.setAttribute('aria-checked', x === b); }});
  g.style.setProperty('--i', i); g.style.setProperty('--sc', b.style.getPropertyValue('--c'));
}})));
</script></body></html>'''
(HERE / 'index.html').write_text(html)
print('ok')
