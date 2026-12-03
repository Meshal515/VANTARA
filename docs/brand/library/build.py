"""نموذج «مكتبتي» 03: المانجا والأنمي والسينما والموحّد، و«آخر المشاهدات» بلهجة VANTARA.
الأعمال حقيقية: AniList (al.json) وCinemeta (cin-*.json). لا يمس التطبيق.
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
PLAY = '<svg width="15" height="15" viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M8 5.6v12.8q0 1.6 1.35.74l9.9-6.4q1.35-.86 0-1.72l-9.9-6.4Q8 4 8 5.6Z"/></svg>'
TICK = '<svg width="12" height="12" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.2 4.2L19 7" fill="none" stroke="currentColor" stroke-width="3.6" stroke-linecap="round" stroke-linejoin="round"/></svg>'
AR = {'Action': 'أكشن', 'Comedy': 'كوميديا', 'Adventure': 'مغامرة', 'Drama': 'دراما', 'Horror': 'رعب', 'Psychological': 'نفسي',
      'Fantasy': 'فانتازيا', 'Romance': 'رومانسي', 'Sports': 'رياضة', 'Mystery': 'غموض', 'Supernatural': 'خارق', 'Thriller': 'إثارة',
      'Crime': 'جريمة', 'Sci-Fi': 'خيال علمي', 'Animation': 'رسوم'}
SEC = {'manga': ('مانجا', '#a36bff', 'manga'), 'anime': ('أنمي', '#4c8dff', 'anime'), 'cinema': ('سينما', '#ff4d5e', 'cinema')}

AL = json.loads((HERE / 'al.json').read_text())['data']
CM = json.loads((HERE / 'cin-movie.json').read_text())['metas']
CS = json.loads((HERE / 'cin-series.json').read_text())['metas']


def al_item(m, sec):
    return {'sec': sec, 'title': m['title']['english'] or m['title']['romaji'], 'cover': m['coverImage']['extraLarge'],
            'wide': m.get('bannerImage') or m['coverImage']['extraLarge'], 'color': m['coverImage'].get('color') or '#8a8a8a',
            'meta': '، '.join(AR.get(g, g) for g in m['genres'][:2]), 'score': (m.get('averageScore') or 0) / 10,
            'units': m.get('chapters') or m.get('episodes')}


def cm_item(m, sec='cinema'):
    tt = m.get('imdb_id') or m['id']
    return {'sec': sec, 'title': m['name'], 'cover': f'https://images.metahub.space/poster/medium/{tt}/img',
            'wide': f'https://images.metahub.space/background/medium/{tt}/img', 'color': '#8a8a8a',
            'meta': '، '.join(AR.get(g, g) for g in (m.get('genres') or [])[:2]) or str(m.get('releaseInfo', '')),
            'score': float(m.get('imdbRating') or 0), 'units': None, 'series': m.get('type') == 'series'}


MANGA = [al_item(m, 'manga') for m in AL['m']['media']]
ANIME = [al_item(m, 'anime') for m in AL['a']['media'] if 'Season' not in (m['title']['english'] or '')]
CINEMA = [cm_item(m) for m in CS[:8]] + [cm_item(m) for m in CM if m.get('imdbRating')][:8]

SUBS = [('all', 'الكل', 19), ('following', 'أتابعها', 15), ('recent', 'آخر المشاهدات', 76), ('later', 'لاحقًا', 3), ('favorite', 'المفضلة', 8), ('done', 'المكتمل', 11)]


def subs(on):
    return '<div class="subw"><div class="sub2" role="tablist">' + ''.join(
        f'<button class="{"on" if k == on else ""}">{t}<em>{n}</em></button>' for k, t, n in SUBS) + '</div></div>'


def filt(on='all'):
    """الموحّد: تصفية الأقسام بمفتاح الأقسام المعتمد (أيقونة واسم، المختار بلونه)."""
    opts = [('all', 'grid', 'الكل', '#f2f2f2')] + [(k, v[2], v[0], v[1]) for k, v in SEC.items()]
    return '<div class="gs filt">' + ''.join(f'<button class="{"on" if k == on else ""}" style="--c:{c}">{ic(i, 20)}<span>{t}</span></button>' for k, i, t, c in opts) + '</div>'


def head(on, unified=False):
    return (f'<header class="lh"><h1>مكتبتي</h1><button class="dl">{ic("download", 20)}<span>التحميلات</span><em>3</em></button></header>'
            f'{subs(on)}{filt() if unified else ""}<div class="tools"><button class="sort" aria-label="الترتيب">{ic("sliders", 18)}</button></div>')


# ═══ التاج: الفرق الوحيد بين بطاقات الأقسام الفرعية ═══
def tag(kind, it, i):
    return '', None  # قرار المالك: بلا تاج، البطاقة كما كانت
    unit = 'الفصل' if it['sec'] == 'manga' else 'الحلقة'
    if kind == 'following':
        if it['sec'] == 'cinema' and not it.get('series'):
            return '<span class="tg b">لم تكمله</span>', 40
        total = it['units'] or 120
        at = max(1, int(total * (0.35 + (i % 5) * 0.12)))
        new = [3, 0, 1, 0, 5, 0, 2, 0][i % 8]
        top = f'<span class="tg new"><b dir="ltr">+{new}</b>جديد</span>' if new else ''
        return top + f'<span class="tg b">{unit}<b dir="ltr">{at}<i>/{total}</i></b></span>', at * 100 // total
    if kind == 'later':
        return '<span class="tg">لم تبدأ</span>', None
    if kind == 'favorite':
        return f'<span class="tg ic">{ic("heart", 13)}</span>', None
    if kind == 'done':
        return f'<span class="tg done">{TICK}مكتمل</span>', 100
    return '', None


def card(it, kind, i, unified=False):
    t, prog = tag(kind, it, i)
    bar = f'<span class="pb"><i style="width:{prog}%"></i></span>' if prog is not None else ''
    mark = ''
    score = f'<small class="sc">{STAR}<span dir="ltr">{it["score"]:.1f}</span></small>' if it['score'] else ''
    return (f'<button class="lc"><span class="cv"><img src="{it["cover"]}" alt="" loading="lazy">{t}{mark}{bar}</span>'
            f'<bdi dir="ltr">{it["title"]}</bdi><small>{it["meta"]}</small>{score}</button>')


def grid(items, kind, unified=False):
    return '<div class="grid">' + ''.join(card(it, kind, i, unified) for i, it in enumerate(items)) + '</div>'


# ═══ آخر المشاهدات بلهجة VANTARA ═══
WHEN = [('اليوم', ['قبل ساعة', 'قبل 3 ساعات']), ('هذا الأسبوع', ['أمس', 'قبل يومين', 'قبل 4 أيام']), ('قبل ذلك', ['الأسبوع الماضي', 'قبل أسبوعين'])]


def unit_of(it, n):
    if it['sec'] == 'manga':
        return 'الفصل', n
    if it['sec'] == 'cinema' and not it.get('series'):
        return 'الفيلم', None
    return 'الحلقة', n


def hero(it):
    label, n = unit_of(it, 7)
    big = f'<span class="hn" dir="ltr">{n:02d}</span>' if n else ''
    left = 'باقي 12 صفحة' if it['sec'] == 'manga' else 'باقي 10 د'
    return (f'<div class="hero" style="--w:{it["color"]}"><img src="{it["wide"]}" alt="" loading="lazy"><span class="hsh"></span>'
            f'<span class="hk">تابع من حيث وقفت</span>{big}'
            f'<span class="hb"><bdi dir="ltr">{it["title"]}</bdi><small>{label}{f" {n}" if n else ""} · {left}</small></span>'
            f'<span class="go big">{PLAY}<span>{"اقرأ" if it["sec"] == "manga" else "تابع"}</span></span>'
            f'<span class="bar"><i style="width:62%"></i></span></div>')


def hcard(it, n, prog, when, unified=False):
    label, num = unit_of(it, n)
    done = prog >= 100
    mark = f'<span class="sm" style="--c:{SEC[it["sec"]][1]}">{ic(SEC[it["sec"]][2], 13)}</span>' if unified else ''
    left = 'انتهى' if done else ('باقي 8 صفحات' if it['sec'] == 'manga' else f'باقي {max(1, 24 - prog * 24 // 100)} د')
    return (f'<div class="hc{" done" if done else ""}" style="--w:{it["color"]}"><div class="st"><img src="{it["wide"]}" alt="" loading="lazy"><span class="sh"></span>'
            f'<span class="epc"><small>{label}</small>{f"<b>{num}</b>" if num else ""}</span><span class="when">{when}</span>{mark}'
            f'<span class="go">{PLAY}<span>{"التالي" if done else "تابع"}</span></span><span class="bar"><i style="width:{prog}%"></i></span></div>'
            f'<div class="ft"><span class="info"><span class="nm"><bdi dir="ltr">{it["title"]}</bdi><button class="more">{DOTS}</button></span>'
            f'<small>{left}</small></span><span class="ps"><img src="{it["cover"]}" alt="" loading="lazy"></span></div></div>')


def hcard2(it, n, prog, when):
    """ب: اللقطة نظيفة بلا شيء فوقها إلا شريط التقدم، وتحتها سطر واحد: الغلاف، ثم الاسم والحلقة والوقت، ثم زر تشغيل."""
    label, num = unit_of(it, n)
    done = prog >= 100
    left = 'انتهت' if done else f'باقي {max(1, 24 - prog * 24 // 100)} د'
    return (f'<div class="h2"><div class="st"><img src="{it["wide"]}" alt="" loading="lazy"><span class="bar"><i style="width:{prog}%"></i></span></div>'
            f'<div class="row2"><span class="ps2"><img src="{it["cover"]}" alt="" loading="lazy"></span>'
            f'<span class="tx2"><bdi dir="ltr">{it["title"]}</bdi><small>{label}{f" {num}" if num else ""} · {left}</small><em>{when}</em></span>'
            f'<button class="pl2" aria-label="{"التالية" if done else "تابع"}">{PLAY}</button></div></div>')


# زر التشغيل: مثلث العائلة الأبيض، والفراغ حوله على شكل المثلث نفسه (حد أسود يتبع الحواف) لا دائرة
PLAYTRI = (f'<svg width="60" height="60" viewBox="-2.5 -2.5 29 29" aria-hidden="true"><path d="{P["playtri"]["d"]}" fill="#f2f2f2" '
           'stroke="#000" stroke-width="4" stroke-linejoin="round" paint-order="stroke"/></svg>')


def hcard3(it, n, prog, when):
    """النهائية: الغلاف وزر التشغيل يتداخلان مع حافة اللقطة السفلى، والمعلومات واضحة بجانب الغلاف."""
    label, num = unit_of(it, n)
    done = prog >= 100
    left = 'انتهت' if done else f'باقي {max(1, 24 - prog * 24 // 100)} د'
    unit = f'<b>{label}{f" {num}" if num else ""}</b>'
    return (f'<div class="h3"><div class="st"><img src="{it["wide"]}" alt="" loading="lazy"><span class="bar"><i style="width:{prog}%"></i></span></div>'
            f'<div class="low"><span class="ps3"><img src="{it["cover"]}" alt="" loading="lazy"></span>'
            f'<button class="pl3" aria-label="{"التالية" if done else "تابع"}">{PLAYTRI}</button>'
            f'<span class="tx3"><bdi dir="ltr">{it["title"]}</bdi><span class="m3">{unit}<i></i><span>{left}</span></span><em>{when}</em></span></div></div>')


def recent3(items):
    progs = [62, 88, 100, 35, 12, 70, 50, 20]
    whens = ['قبل ساعة', 'أمس', 'قبل يومين', 'قبل 3 أيام', 'الأسبوع الماضي', 'الأسبوع الماضي', 'قبل أسبوعين', 'قبل أسبوعين']
    eps = [7, 19, 112, 24, 9, 3, 61, 140]
    return '<div class="hist h3l">' + ''.join(hcard3(it, eps[k], progs[k], whens[k]) for k, it in enumerate(items)) + '</div>'


def recent2(items):
    progs = [62, 88, 100, 35, 12, 70, 50, 20]
    whens = ['قبل ساعة', 'أمس', 'قبل يومين', 'قبل 3 أيام', 'الأسبوع الماضي', 'الأسبوع الماضي', 'قبل أسبوعين', 'قبل أسبوعين']
    eps = [7, 19, 112, 24, 9, 3, 61, 140]
    return '<div class="hist">' + ''.join(hcard2(it, eps[k], progs[k], whens[k]) for k, it in enumerate(items)) + '</div>'


def recent(items, unified=False):
    """قرار المالك: لقطة من الحلقة مع غلاف العمل، للأنمي والسينما. المانجا تبقى كما هي في التطبيق."""
    progs = [62, 88, 100, 35, 12, 70, 50, 20]
    whens = ['قبل ساعة', 'أمس', 'قبل يومين', 'قبل 3 أيام', 'الأسبوع الماضي', 'الأسبوع الماضي', 'قبل أسبوعين', 'قبل أسبوعين']
    eps = [7, 19, 112, 24, 9, 3, 61, 140]
    return '<div class="hist">' + ''.join(hcard(it, eps[k], progs[k], whens[k], unified) for k, it in enumerate(items)) + '</div>'


def phone(inner):
    return f'<figure class="phone"><div class="scr">{inner}</div></figure>'


def mix(*lists):
    out = []
    for row in zip(*lists):
        out.extend(row)
    return out


UNI = mix(MANGA[:6], ANIME[:6], CINEMA[:6])
UNI_RECENT = [ANIME[2], MANGA[1], CINEMA[4], ANIME[0], MANGA[2], CINEMA[0], ANIME[5], MANGA[5]]
A_RECENT = [ANIME[2], ANIME[0], ANIME[5], ANIME[3], ANIME[7], ANIME[6], ANIME[1], ANIME[4]]
PHONES = [
    ('أنمي · آخر المشاهدات', head('recent') + recent3(A_RECENT)),
    ('سينما · آخر المشاهدات', head('recent') + recent3(CINEMA[:8])),
]
TAGS = ''.join(f'<div class="tagcol"><b>{name}</b>{grid([it], kind)}</div>' for name, kind, it in
               [('الكل', 'all', MANGA[3]), ('أتابعها', 'following', MANGA[0]), ('لاحقًا', 'later', ANIME[3]), ('المفضلة', 'favorite', CINEMA[2]), ('المكتمل', 'done', ANIME[0])])

desk_recent = f'<div class="desk"><div class="dwrap">{head("recent")}{recent3(A_RECENT)}</div></div>'
desk_uni = f'<div class="desk"><div class="dwrap">{head("all", True)}{grid(UNI[:18], "all", True)}</div></div>'

CSS = (HERE.parent / 'settings' / 'style.css').read_text() + (HERE / 'library.css').read_text()
html = f'''<!DOCTYPE html>
<html lang="ar" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>VANTARA — مكتبتي</title><style>{CSS}</style></head><body><main class="doc">
<h1>مكتبتي: نموذج 04</h1>
<p>المانجا كما هي بلا تغيير. «آخر المشاهدات» في الأنمي والسينما بطاقة واحدة: لقطة من الحلقة مع غلاف العمل. البطاقات بلا تاج. الأعمال حقيقية.</p>
<h2>الجوال</h2>
<div class="phones">{"".join(f'<div class="pcol"><b class="pl">{n}</b>{phone(x)}</div>' for n, x in PHONES)}</div>
<h2>الكمبيوتر: أنمي · آخر المشاهدات</h2>
{desk_recent}
<h2>الكمبيوتر: الموحّد · الكل</h2>
{desk_uni}
</main>
<script>
document.querySelectorAll('.sub2').forEach(g => {{
  const on = g.querySelector('.on'); if (on) g.scrollLeft = on.offsetLeft - g.clientWidth / 2 + on.offsetWidth / 2;
  g.addEventListener('click', e => {{
    const b = e.target.closest('button'); if (!b || b.classList.contains('on')) return;
    g.querySelectorAll('button').forEach(x => x.classList.toggle('on', x === b));
    g.scrollTo({{ left: b.offsetLeft - g.clientWidth / 2 + b.offsetWidth / 2, behavior: 'smooth' }});
  }});
}});
document.querySelectorAll('.gs').forEach(g => g.querySelectorAll('button').forEach(b => b.addEventListener('click', () => {{
  if (b.classList.contains('on')) return;
  g.querySelectorAll('button').forEach(x => {{ x.classList.toggle('on', x === b); x.classList.remove('pop'); }});
  void b.offsetWidth; b.classList.add('pop');
}})));
</script></body></html>'''
(HERE / 'index.html').write_text(html)
print('ok', len(MANGA), len(ANIME), len(CINEMA))
