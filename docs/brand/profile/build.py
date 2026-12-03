"""نموذج الملف الشخصي الجديد (للمراجعة، لا يمس التطبيق). المحتوى من profile.js الحالي.
الأغلفة هنا ألوان وأسماء متخيلة مكان أغلفة الأعمال الحقيقية.
التشغيل: python3 docs/brand/profile/build.py
"""
import json
import sys
from pathlib import Path
HERE = Path(__file__).parent
sys.path.insert(0, str(HERE.parent / 'icons'))
from page import OLD, P  # noqa: E402


def ic(k, size=22):
    body = f'<path fill-rule="evenodd" fill="currentColor" d="{P[k]["d"]}"/>' if k in P else OLD[k][1]
    return f'<svg width="{size}" height="{size}" viewBox="0 0 24 24" aria-hidden="true">{body}</svg>'


CHEV = '<svg class="chev" width="16" height="16" viewBox="0 0 24 24" aria-hidden="true"><path d="M14.5 6 8.5 12l6 6" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></svg>'
BACK = '<svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true"><path d="M9.5 6l6 6-6 6" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>'
SECTIONS = [('anime', 'أنمي', '#4c8dff'), ('manga', 'مانجا', '#a36bff'), ('cinema', 'سينما', '#ff4d5e')]

# أعمال حقيقية من AniList (works.json): أغلفتها وبنراتها تُحمَّل من شبكة AniList
_SKIP = {'Attack on Titan Season 2', 'Attack on Titan Season 3', 'Attack on Titan Final Season', 'My Hero Academia Season 2'}
WORKS = [(m['title']['english'] or m['title']['romaji'], m['coverImage']['extraLarge'], m['bannerImage'])
         for m in json.loads((HERE / 'works.json').read_text())['data']['Page']['media']
         if (m['title']['english'] or m['title']['romaji']) not in _SKIP]


def cover(i, cls='cv', banner=False):
    t, c, b = WORKS[i % len(WORKS)]
    return f'<span class="{cls}"><img src="{b if banner and b else c}" alt="" loading="lazy"></span>'


def poster(i, sub=None, prog=None):
    t = WORKS[i % len(WORKS)][0]
    bar = f'<span class="pg"><i style="width:{prog}%"></i></span>' if prog is not None else ''
    return f'<button class="po">{cover(i)}{bar}<bdi dir="ltr">{t}</bdi>{f"<small>{sub}</small>" if sub else ""}</button>'


def shelf(title, meta, items, wide=False):
    n = 6 if wide else 8
    cards = ''.join(poster(i, s, p) for i, s, p in items[:n])
    return (f'<section class="sh"><header><h2>{title}</h2><span class="meta">{meta}</span><button class="all">الكل{CHEV}</button></header>'
            f'<div class="strip">{cards}</div></section>')


def gs(on=0):
    return '<div class="gs" role="radiogroup" aria-label="القسم">' + ''.join(
        f'<button class="{"on" if i == on else ""}" style="--c:{c}">{ic(k, 20)}<span>{t}</span></button>' for i, (k, t, c) in enumerate(SECTIONS)) + '</div>'


def stats():
    time = [('1:20', 'ساعة', 'اليوم'), ('9:40', 'ساعة', 'هذا الأسبوع'), ('21', 'يوم', 'من البداية')]
    t = ''.join(f'<span><strong><b dir="ltr">{v}</b><em>{u}</em></strong><small>{l}</small></span>' for v, u, l in time)
    counts = [('42', 'أنمي في قائمتك'), ('96', 'أنمي شاهدته'), ('1,318', 'حلقة')]
    c = ''.join(f'<span><b dir="ltr">{v}</b>{l}</span>' for v, l in counts)
    return (f'<button class="stats2"><span class="st-h"><span>وقت المشاهدة</span>{CHEV}</span><span class="st-time">{t}</span>'
            f'<span class="st-c">{c}</span></button>')


def now_card():
    return (f'<button class="now">{cover(2, "cv nowc")}<span class="tx"><span class="lbl"><i></i>تشاهد الآن</span>'
            f'<bdi class="nwt" dir="ltr">{WORKS[2][0]}</bdi><small>الحلقة 7 · باقي 12 د</small><span class="pg"><i style="width:62%"></i></span></span>{CHEV}</button>')


def top5():
    first = (f'<button class="t1">{cover(0, "cv t1c", banner=True)}<span class="rk gold">1</span><span class="t1tx"><bdi dir="ltr">{WORKS[0][0]}</bdi><small>الأول عندك</small></span></button>')
    rest = ''.join(f'<button class="tn">{cover(i)}<span class="rk">{i + 1}</span><bdi dir="ltr">{WORKS[i][0]}</bdi></button>' for i in range(1, 5))
    return (f'<section class="sh top"><header><h2>أفضل 5</h2><button class="all">ترتيب</button></header>'
            f'<div class="t5">{first}<div class="t4">{rest}</div></div></section>')


def identity(own=True, wide=False):
    actions = (f'<div class="acts"><button class="btn pri">{ic("user", 18)}تعديل الملف</button>'
               f'<button class="btn">{ic("sliders", 18)}الإعدادات</button></div>') if own else ''
    return (f'<div class="idn"><span class="face"><span class="av">ح</span><i class="on"></i></span>'
            f'<h1 dir="auto">{"حسابي" if own else "صديقك"}</h1><p class="hd"><span dir="ltr">@{"me" if own else "friend"}</span><span class="live"><i></i>متصل الآن</span></p>'
            f'<p class="bio" dir="auto">أتابع الأنمي كل ليلة، والمانجا في الويكند. أحب القصص اللي تبدأ هادية وتنفجر.</p>'
            f'{actions}{now_card()}</div>')


ITEMS = [(i, None, None) for i in range(12)]
RECENT = [(i, f'الحلقة {e}', p) for i, e, p in [(3, 12, 80), (5, 4, 30), (7, 9, 100), (1, 21, 55), (9, 2, 10), (4, 17, 90), (6, 3, 40), (8, 1, 5)]]


def shelves(wide=False):
    return (shelf('في قائمته', '18 أنمي', ITEMS[2:], wide) + shelf('آخر ما شاهد', 'هذا الأسبوع', RECENT, wide)
            + shelf('شاهد لاحقًا', '9 أنمي', ITEMS[5:] + ITEMS[:5], wide) + shelf('المفضلة', '24 عمل', ITEMS[::-1], wide)
            + shelf('أكمله', '31 أنمي', ITEMS[3:] + ITEMS[:3], wide))


def banner(i=2):
    return f'<div class="bn img"><img src="{WORKS[i][2]}" alt=""><span class="shade"></span></div>'


def topbar(own=True):
    if own:
        return f'<div class="tb"><span></span><span class="tbr"><button class="rb">{ic("friends", 20)}</button></span></div>'
    return f'<div class="tb"><button class="rb">{BACK}</button><span class="tbr"><button class="rb">{ic("friends", 20)}</button></span></div>'


def phone(own=True, hue=200, themed=False):
    return (f'<figure class="phone{" themed" if themed else ""}"><div class="scr">{topbar(own)}{banner(hue)}{identity(own)}'
            f'{top5()}<div class="secbar">{gs()}{stats()}</div>{shelves()}</div></figure>')


desktop = (f'<div class="desk">{banner(2)}<div class="dgrid"><aside class="dside">{identity(True, True)}</aside>'
           f'<main class="dmain">{top5()}<div class="secbar wide">{gs()}{stats()}</div>{shelves(True)}</main></div></div>')

CSS = (HERE.parent / 'settings' / 'style.css').read_text() + (HERE / 'profile.css').read_text()
html = f'''<!DOCTYPE html>
<html lang="ar" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>VANTARA — الملف الشخصي</title><style>{CSS}</style></head><body><main class="doc">
<h1>الملف الشخصي: نموذج 01</h1>
<p>صفحة شخص لا لوحة أرقام. البنر الحريري يأخذ لونه من صورتك كما الآن، والواجهة حوله أبيض وأسود. أفضل 5 للأقسام كلها، وتحتها مفتاح الأقسام يبدّل الأرقام والرفوف. الأغلفة متخيلة.</p>
<h2>الجوال: ملفك، وملف صديق بلون خلفيته الخاص</h2>
<div class="phones">{phone(True, 2)}{phone(False, 13, themed=True)}</div>
<h2>الكمبيوتر: الهوية عمود ثابت، والمحتوى شبكات بلا تمرير أفقي</h2>
{desktop}
</main>
<script>
document.querySelectorAll('.gs').forEach(g => g.querySelectorAll('button').forEach(b => b.addEventListener('click', () => {{
  if (b.classList.contains('on')) return;
  g.querySelectorAll('button').forEach(x => {{ x.classList.toggle('on', x === b); x.classList.remove('pop'); }});
  void b.offsetWidth; b.classList.add('pop');
}})));
</script></body></html>'''
(HERE / 'index.html').write_text(html)
print('ok')
