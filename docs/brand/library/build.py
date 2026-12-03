"""نموذج «مكتبتي» الجديد (للمراجعة، لا يمس التطبيق). الأعمال حقيقية من AniList (manga.json وanime.json).
التشغيل: python3 docs/brand/library/build.py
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


STAR = '<svg width="12" height="12" viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M12 2.8l2.7 6 6.5.6-4.9 4.3 1.5 6.4L12 16.8l-5.8 3.3 1.5-6.4-4.9-4.3 6.5-.6z"/></svg>'
DOTS = '<svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="5" r="2" fill="currentColor"/><circle cx="12" cy="12" r="2" fill="currentColor"/><circle cx="12" cy="19" r="2" fill="currentColor"/></svg>'
AR = {'Action': 'أكشن', 'Comedy': 'كوميديا', 'Adventure': 'مغامرة', 'Drama': 'دراما', 'Horror': 'رعب', 'Psychological': 'نفسي',
      'Fantasy': 'فانتازيا', 'Romance': 'رومانسي', 'Sports': 'رياضة', 'Mystery': 'غموض', 'Supernatural': 'خارق'}
load = lambda f: json.loads((HERE / f).read_text())['data']['Page']['media']
MANGA = load('manga.json')
ANIME = [m for m in load('anime.json') if 'Season' not in (m['title']['english'] or '')]
title = lambda m: m['title']['english'] or m['title']['romaji']

# الأقسام الفرعية: (مفتاح، أيقونة، اسم، عدد)
SUBS = [('all', 'grid', 'الكل', 19), ('following', 'library', 'أتابعها', 15), ('recent', 'history', 'آخر المشاهدات', 76),
        ('later', 'clock', 'لاحقًا', 3), ('favorite', 'heart', 'المفضلة', 8), ('done', 'check', 'المكتمل', 11)]


def subs(on, color):
    """الأقسام الفرعية بالأسماء وحدها بلا أيقونات (قرار المالك: الاسم أوضح). المختار أكبر وأبيض وعدده معه،
    والباقي رمادي أصغر. في الجوال يتمرر السطر أفقيًا، والحاوية تملك تلاشي حافتها."""
    return '<div class="subw"><div class="sub2" role="tablist">' + ''.join(
        f'<button class="{"on" if k == on else ""}" data-k="{k}">{t}<em>{n}</em></button>' for k, _, t, n in SUBS) + '</div></div>'


def head(color, on='following'):
    return (f'<header class="lh"><h1>مكتبتي</h1><button class="dl">{ic("download", 20)}<span>التحميلات</span><em>3</em></button></header>'
            f'{subs(on, color)}')


def tools(n):
    return f'<div class="tools"><span class="cnt"></span><button class="sort" aria-label="الترتيب">{ic("sliders", 18)}</button></div>'


def grid(items):
    cards = []
    for m in items:
        g = '، '.join(AR.get(x, x) for x in m['genres'][:2])
        cards.append(f'<button class="lc"><span class="cv"><img src="{m["coverImage"]["extraLarge"]}" alt="" loading="lazy"></span>'
                     f'<bdi dir="ltr">{title(m)}</bdi><small>{g}</small><small class="sc">{STAR}<span dir="ltr">{m["averageScore"] / 10:.1f}</span></small></button>')
    return '<div class="grid">' + ''.join(cards) + '</div>'


RECENT = [(0, 7, 62, 'قبل ساعة'), (2, 19, 88, 'أمس'), (5, 112, 100, 'قبل يومين'), (3, 24, 35, 'قبل 3 أيام'), (6, 9, 12, 'الأسبوع الماضي'), (7, 1080, 70, 'الأسبوع الماضي')]


def recent(n=6):
    out = []
    for i, ep, prog, when in RECENT[:n]:
        m = ANIME[i]
        done = prog >= 100
        out.append(
            f'<div class="hc{" done" if done else ""}"><div class="st"><img src="{m["bannerImage"] or m["coverImage"]["extraLarge"]}" alt="" loading="lazy"><span class="sh"></span>'
            f'<span class="epc"><small>الحلقة</small><b>{ep}</b></span><span class="when">{when}</span>'
            f'<span class="go">{ic("play", 16)}<span>{"التالية" if done else "تابع"}</span></span><span class="bar"><i style="width:{prog}%"></i></span></div>'
            f'<div class="ft"><span class="info"><span class="nm"><bdi dir="ltr">{title(m)}</bdi><button class="more">{DOTS}</button></span>'
            f'<small>{"شوهدت كاملة" if done else f"باقي {max(1, 24 - prog * 24 // 100)} د"}</small></span>'
            f'<span class="ps"><img src="{m["coverImage"]["extraLarge"]}" alt="" loading="lazy"></span></div></div>')
    return '<div class="hist">' + ''.join(out) + '</div>'


def phone(inner):
    return f'<figure class="phone"><div class="scr">{inner}</div></figure>'


MANGA_C, ANIME_C, CINEMA_C = '#a36bff', '#4c8dff', '#ff4d5e'
p1 = phone(head(MANGA_C) + tools(15) + grid(MANGA[:12]))
p2 = phone(head(ANIME_C, 'recent') + tools(76) + recent())
desk = (f'<div class="desk"><div class="dwrap">{head(MANGA_C)}{tools(15)}{grid(MANGA[:18])}</div></div>')
desk2 = (f'<div class="desk"><div class="dwrap">{head(ANIME_C, "recent")}{tools(76)}{recent(6)}</div></div>')

CSS = (HERE.parent / 'settings' / 'style.css').read_text() + (HERE / 'library.css').read_text()
html = f'''<!DOCTYPE html>
<html lang="ar" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>VANTARA — مكتبتي</title><style>{CSS}</style></head><body><main class="doc">
<h1>مكتبتي: نموذج 01</h1>
<p>بلا شريط علوي ولا ألسنة. «مكتبتي» عنوان كبير وبجانبه زر التحميلات واضح. الأقسام الفرعية الستة أيقونات متجاورة، والمختار يتمدد ويظهر اسمه وعدده بلون القسم. «آخر المشاهدات» بطاقة الأنمي نفسها للأنمي والسينما. الأعمال حقيقية من AniList.</p>
<h2>الجوال: مانجا «أتابعها»، وأنمي «آخر المشاهدات»</h2>
<div class="phones">{p1}{p2}</div>
<h2>الكمبيوتر: مانجا «أتابعها»</h2>
{desk}
<h2>الكمبيوتر: أنمي «آخر المشاهدات» (والسينما مثلها)</h2>
{desk2}
</main>
<script>
document.querySelectorAll('.sub2').forEach(g => {{
  g.querySelector('.on')?.scrollIntoView({{ inline: 'center', block: 'nearest' }});
  g.addEventListener('click', e => {{
    const b = e.target.closest('button'); if (!b || b.classList.contains('on')) return;
    g.querySelectorAll('button').forEach(x => x.classList.toggle('on', x === b));
    b.scrollIntoView({{ behavior: 'smooth', inline: 'center', block: 'nearest' }});
  }});
}});
</script></body></html>'''
(HERE / 'index.html').write_text(html)
print('ok')
