"""نموذج المشغّل الجديد بكل أقسامه (للمراجعة، لا يمس التطبيق). الجوال بالعرض والكمبيوتر.
المحتوى من PlayerActivity.kt الحالي، ولقطات الحلقات حقيقية (eps.json من ani.zip).
التشغيل: python3 docs/brand/player/build.py
"""
import json
import sys
from pathlib import Path
HERE = Path(__file__).parent
sys.path.insert(0, str(HERE.parent / 'icons'))
from page import OLD, P  # noqa: E402

EPS = json.loads((HERE / 'eps.json').read_text())
CUR = 7
VID = EPS[CUR - 1]['img']


def ic(k, size=22, cls=''):
    body = f'<path fill-rule="evenodd" fill="currentColor" d="{P[k]["d"]}"/>' if k in P else OLD[k][1]
    return f'<svg class="{cls}" width="{size}" height="{size}" viewBox="0 0 24 24" aria-hidden="true">{body}</svg>'


# سهما التقديم والرجوع: الاتجاه «ب» (icons/seek.json) كما اعتمده المالك في لقطات المشغّل (4 ديسمبر): رأس الرجوع يسار ورأس التقديم يمين،
# والرقم داخل الحلقة. نفس رسمة المشغّل الأصلي (Ui.kt: SeekArrows)
SEEK = json.loads((HERE.parent / 'icons' / 'seek.json').read_text())['b']
SEEK_ICON = {'seekback': (SEEK['back'], 13.0), 'seekfwd': (SEEK['fwd'], 11.0)}


def gap_icon(k, size):
    """أيقونة بيضاء بفراغ أسود على شكلها نفسه (قاعدة زر التشغيل)."""
    d, cx = SEEK_ICON.get(k, (P.get(k, {}).get('d'), None))
    num = (f'<text x="{cx}" y="15.4" text-anchor="middle" font-size="6.6" font-weight="800" fill="#f2f2f2" stroke="#000" '
           'stroke-opacity=".55" stroke-width="1.6" paint-order="stroke" font-family="Ref Latin, sans-serif">10</text>') if cx else ''
    return (f'<svg width="{size}" height="{size}" viewBox="-2.5 -2.5 29 29" aria-hidden="true"><path d="{d}" fill="#f2f2f2" '
            f'stroke="#000" stroke-opacity=".55" stroke-width="3" stroke-linejoin="round" paint-order="stroke" fill-rule="evenodd"/>{num}</svg>')


CHEV = '<svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true"><path d="M9.5 6l6 6-6 6" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></svg>'
TICK = '<svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.2 4.2L19 7" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"/></svg>'


def seg(items, on, cls=''):
    """قاعدة المجموعات: أسماء بلا أيقونات، المختار أكبر وأبيض."""
    return f'<div class="seg2 {cls}">' + ''.join(f'<button class="{"on" if i == on else ""}">{t}</button>' for i, t in enumerate(items)) + '</div>'


SUB = 'ما دام عندي القوة، بحمي اللي حولي'


def subtitle(style=''):
    return f'<p class="subt {style}"><span>{SUB}</span></p>'


# ═══ الطبقة الأساسية ═══
# شريط الوقت كمرجع المالك (لقطات المشغّل، 4 ديسمبر 2026): ينقسم عند المقدمة والنهاية بفراغات صغيرة،
# كل قطعة تمتلئ بما شوهد منها، والمقبض فوق الموضع
CHAPTERS = [(0, .06), (.06, .13), (.13, .88), (.88, 1)]
PLAYED, BUFFERED = .54, .72


def bar():
    def piece(a, b):
        fill = max(0, min(1, (PLAYED - a) / (b - a)))
        buf = max(0, min(1, (BUFFERED - a) / (b - a)))
        return (f'<span class="sg" style="flex:{b - a:.3f}"><i class="buf" style="width:{buf * 100:.1f}%"></i>'
                f'<i class="play" style="width:{fill * 100:.1f}%"></i></span>')
    return f'<div class="bar seg">{"".join(piece(a, b) for a, b in CHAPTERS)}<b></b></div>'


BAR = bar()


def top():
    return (f'<div class="top"><button class="ib back">{CHEV}</button><span class="ttl"><b dir="ltr">JUJUTSU KAISEN</b>'
            f'<small>الحلقة {CUR} · <bdi dir="ltr">{EPS[CUR - 1]["title"]}</bdi></small></span>'
            f'<span class="topl"><button class="ib">{ic("camera", 22)}</button><button class="ib">{ic("fit", 22)}</button><button class="ib">{ic("more", 22)}</button></span></div>')


def center(playing=True):
    mid = gap_icon('pause' if playing else 'playtri', 78)
    return (f'<div class="mid"><button class="sk">{gap_icon("seekback", 52)}</button>'
            f'<button class="pp">{mid}</button><button class="sk">{gap_icon("seekfwd", 52)}</button></div>')


def bottom(skip=True):
    right = [('cc', 'الترجمة'), ('audio', 'المسارات'), ('speed', 'السرعة'), ('lock', 'القفل')]
    left = [('server', 'السيرفرات'), ('episodes', 'الحلقات'), ('nexttrack', 'التالية')]
    r = '<button class="ac q"><span class="qb">HD</span><span>الجودة</span></button>' + ''.join(f'<button class="ac">{ic(i, 20)}<span>{t}</span></button>' for i, t in right)
    l = ''.join(f'<button class="ac">{ic(i, 20)}<span>{t}</span></button>' for i, t in left)
    sk = '<button class="skip">تخطَّ المقدمة</button>' if skip else ''
    return (f'<div class="bot">{sk}<div class="tl"><span class="t" dir="ltr">12:40</span>{BAR}'
            f'<span class="t" dir="ltr">-10:58</span></div><div class="acts"><div class="grpR">{r}</div><div class="grpL">{l}</div></div></div>')


def frame(inner, kind='phone', dim=False, sub=None):
    return (f'<div class="pv {kind}{" dim" if dim else ""}"><img class="vid" src="{VID}" alt=""><span class="scrim"></span>'
            f'{subtitle(sub) if sub is not None else ""}{inner}</div>')


def panel(title, body, wide=False, side='R', fit=False):
    """اللوحة تفتح من جهة زرها: أزرار اليمين (الجودة والترجمة والمسارات والسرعة) يمين، وأزرار اليسار (السيرفرات والحلقات) يسار."""
    return f'<aside class="pn{" wide" if wide else ""}{" fit" if fit else ""} side{side}"><header><h2>{title}</h2></header><div class="pb">{body}</div></aside>'


def row(title, sub=None, on=False, tag=None, lead=None):
    t = f'<span class="tg">{tag}</span>' if tag else ''
    return (f'<button class="rw{" on" if on else ""}">{lead or ""}<span class="tx"><strong>{title}</strong>{f"<small>{sub}</small>" if sub else ""}</span>{t}'
            f'<span class="ck">{TICK if on else ""}</span></button>')


# ═══ المسارات: اللغات ثم مسارات اللغة المختارة ═══
LANGS = [('العربية', 3), ('الإنجليزية', 2), ('الإسبانية', 1), ('الفرنسية', 1), ('اليابانية', 1)]


def subtitles(tab=0):
    if tab == 0:
        langs = '<div class="langs">' + ''.join(f'<button class="lg{" on" if i == 0 else ""}">{n}<em>{c}</em></button>' for i, (n, c) in enumerate(LANGS)) + '<button class="lg off">إيقاف</button></div>'
        lst = (row('العربية', 'من الفيديو', True) + row('العربية', 'إضافية · ترجمة المجتمع') + row('العربية اللبنانية', 'إضافية · OSN+'))
        body = f'{seg(["اختيار الترجمة", "الضبط"], 0, "big")}<div class="two">{langs}<div class="lst">{lst}</div></div>'
    else:
        def blk(t, items, on):
            return f'<section class="blk"><h3>{t}</h3>{seg(items, on)}</section>'
        timing = ('<section class="blk"><h3>التوقيت</h3><div class="stp"><button>أبكر 0.5</button><button>أبكر 0.1</button><span class="sv" dir="ltr">+0.3 ث</span>'
                  '<button>أتأخر 0.1</button><button>أتأخر 0.5</button></div><button class="rs">تصفير التوقيت</button></section>')
        body = (f'{seg(["اختيار الترجمة", "الضبط"], 1, "big")}' + timing + blk('الحجم', ['صغير', 'متوسط', 'كبير', 'كبير جدًا'], 2)
                + blk('الموضع', ['أسفل', 'أعلى قليلًا', 'أعلى'], 0) + blk('الخلفية', ['ظل', 'خلفية داكنة'], 0))
    return panel('الترجمة', body)


def audio():
    lst = row('اليابانية', 'الأصلي · ستيريو', True) + row('العربية', 'مدبلج · ستيريو') + row('الإنجليزية', 'مدبلج · أحادي')
    return panel('المسارات', f'<div class="lst solo">{lst}</div>', fit=True)


def quality():
    lst = row('تلقائي', 'يختار حسب سرعة الشبكة', True) + row('1080p') + row('720p') + row('480p')
    return panel('الجودة', f'<div class="lst solo">{lst}</div>', fit=True)


SPEEDS = ['0.5', '0.75', '1', '1.25', '1.5', '1.75', '2']


def speed(cur=2):
    """عجلة عمودية: المختار في المنتصف كبير وبارز، وما فوقه وتحته يميل ويبهت كأسطوانة، وتدور بلا نهاية (بعد 2 يرجع 0.5)."""
    n = len(SPEEDS)
    items = []
    for d in range(-3, 4):
        v = SPEEDS[(cur + d) % n]
        items.append(f'<span class="wi" style="--d:{d}"><b dir="ltr">{v}<i>×</i></b>{"<small>عادية</small>" if v == "1" and d == 0 else ""}</span>')
    return panel('السرعة', f'<div class="wheel"><span class="lens"></span>{"".join(items)}</div><p class="whint">اسحب للأعلى أو للأسفل</p>', fit=True)


def more():
    nxt = f'<section class="blk"><h3>الحلقة التالية تلقائيًا</h3>{seg(["إيقاف", "5 ث", "10 ث", "15 ث"], 2)}</section>'
    lst = (row('تخطي المقدمة والنهاية', 'تلقائي للمقدمة · يدوي للنهاية', lead=ic('nexttrack', 20)) + row('قفل الشاشة', 'يمنع اللمس العارض أثناء المشاهدة', lead=ic('lock', 20))
           + row('رشّح الحلقة لصديق', 'تصله في المجلس ويفتحها من عنده', lead=ic('friends', 20)) + row('الشبكة', 'Sakura · 18 Mbps', lead=ic('server', 20))
           + row('تسخين كامل على باقة الجوال', 'مطفأ: على Wi-Fi يعمل دائمًا', lead=ic('download', 20)))
    return panel('المزيد', f'<div class="lst solo">{lst}</div>{nxt}', side='L')


def episodes(wide=False):
    cards = []
    for e in EPS[:12]:
        n = e['n']
        state = 'now' if n == CUR else ('done' if n < CUR else '')
        prog = 100 if n < CUR else (46 if n == CUR else 0)
        tag = '<span class="nowt">يعمل الآن</span>' if n == CUR else ''
        cards.append(f'<button class="ep {state}"><span class="es"><img src="{e["img"]}" alt="" loading="lazy">'
                     f'{f"<span class=pg><i style=width:{prog}%></i></span>" if prog else ""}</span>'
                     f'<span class="et"><b>{n}</b><bdi dir="ltr">{e["title"]}</bdi><small>{e["min"]} د</small>{tag}</span></button>')
    body = f'{seg(["الموسم 1", "الموسم 2", "الفيلم 0"], 0, "big")}<div class="eps">{"".join(cards)}</div>'
    return panel('الحلقات', body, wide, side='L')


def servers():
    def s(name, q, kind, ready, on=False, fast=False):
        dot = '<i class="rd"></i>' if ready else '<i class="rd off"></i>'
        sub = f'{q} · {kind}' + (' · يبدأ أسرع' if fast else '')
        return row(name, sub, on, tag=None, lead=dot)
    body = ('<button class="best">' + ic('playtri', 16) + '<span>شغّل الأفضل</span></button>'
            + '<h4 class="grp">جاهز</h4>' + s('Sakura', '1080p', 'مباشر', True, True) + s('Kitsune', '1080p', 'تورنت', True, fast=True) + s('Hikari', '720p', 'مباشر', True)
            + '<h4 class="grp">يتجهّز</h4>' + s('Raijin', '1080p', 'تورنت', False) + s('Mizu', '480p', 'مباشر', False))
    return panel('السيرفرات', body, side='L')


def next_card():
    e = EPS[CUR]
    return (f'<div class="next"><span class="nt"><small>الحلقة التالية خلال 5</small>'
            f'<b>الحلقة {e["n"]} · <bdi dir="ltr">{e["title"]}</bdi></b><span class="nb"><button class="w">{ic("playtri", 14)}شغّل الآن</button><button>إلغاء</button></span></span>'
            f'<span class="ns"><img src="{e["img"]}" alt=""><i class="ring"></i></span></div>')


def locked():
    return f'<div class="lockv"><button class="lk">{ic("lock", 26)}</button><small>اضغط مرتين لفتح القفل</small></div>'



# ═══ الكمبيوتر: نفس ترتيب مشغّل ويندوز (Debug) ═══
# الأدوات كلها في الصف السفلي، والقائمة تنبثق فوق زرها نفسه (و«المزيد» تحت زره في الأعلى)، لا لوحة جانبية.
def pc_top():
    return (f'<div class="top"><button class="ib back">{CHEV}</button><span class="ttl"><b dir="ltr">JUJUTSU KAISEN</b>'
            f'<small>الحلقة {CUR} · <bdi dir="ltr">{EPS[CUR - 1]["title"]}</bdi></small></span>'
            f'<span class="topl"><button class="ib">{ic("friends", 22)}</button><button class="ib">{ic("fit", 22)}</button><button class="ib" data-a="more">{ic("more", 22)}</button></span></div>')


def pc_bottom(active=None):
    def b(key, icon, name):
        return f'<button class="ac{" act" if key == active else ""}" data-a="{key}">{ic(icon, 22)}<span>{name}</span></button>'
    # بالعربي من الحافة إلى الوسط: يمينًا السرعة ثم المسارات ثم الترجمة ثم الجودة، ويسارًا السيرفرات ثم الحلقات ثم التالية ثم الصوت
    right = (b('speed', 'speed', 'السرعة') + b('audio', 'audio', 'المسارات') + b('subtitles', 'cc', 'الترجمة')
             + f'<button class="ac q{" act" if active == "quality" else ""}" data-a="quality"><span class="qb">HD</span><span>الجودة</span></button>')
    left = (f'<span class="vol"><span class="vr"><i></i></span>{ic("volume", 22)}</span>' + b('next', 'nexttrack', 'التالية')
            + b('episodes', 'episodes', 'الحلقات') + b('servers', 'server', 'السيرفرات'))
    mid = (f'<span class="pcmid"><button class="sk">{gap_icon("seekback", 46)}</button><button class="pp">{gap_icon("pause", 58)}</button>'
           f'<button class="sk">{gap_icon("seekfwd", 46)}</button></span>')
    return (f'<div class="bot pcb"><div class="tl"><span class="t" dir="ltr">12:40</span>{BAR}'
            f'<span class="t" dir="ltr">-10:58</span></div><div class="pcrow"><div class="grpR">{right}</div>{mid}<div class="grpL">{left}</div></div></div>')


def pop(kind, inner_panel):
    """القائمة المنبثقة: نفس محتوى لوحة الجوال، بمقاس الكمبيوتر وفوق زرها."""
    return f'<div class="pop pop-{kind}">{inner_panel}</div>'


def pc(active=None, popup='', sub=None):
    return frame(pc_top() + pc_bottom(active) + popup, 'pc', sub=sub)

controls = top() + center() + bottom()
PH = [
    ('عناصر التحكم', frame(controls)),
    ('الترجمة · اختيارها (العربية أولًا)', frame(subtitles(0), dim=True)),
    ('الترجمة · الضبط (تتغير حيّة خلفه)', frame(subtitles(1), dim=True, sub='big')),
    ('المسارات (الصوت)', frame(audio(), dim=True)),
    ('الجودة', frame(quality(), dim=True)),
    ('السرعة', frame(speed(), dim=True)),
    ('الحلقات', frame(episodes(), dim=True)),
    ('السيرفرات', frame(servers(), dim=True)),
    ('المزيد', frame(more(), dim=True)),
    ('نهاية الحلقة', frame(next_card())),
    ('القفل', frame(locked())),
]
PC = [
    ('الكمبيوتر: عناصر التحكم', pc()),
    ('الكمبيوتر: الترجمة · اختيارها (فوق زرها)', pc('subtitles', pop('subtitles', subtitles(0)))),
    ('الكمبيوتر: الترجمة · الضبط', pc('subtitles', pop('subtitles', subtitles(1)), sub='big')),
    ('الكمبيوتر: المسارات', pc('audio', pop('audio', audio()))),
    ('الكمبيوتر: السرعة', pc('speed', pop('speed', speed()))),
    ('الكمبيوتر: الجودة', pc('quality', pop('quality', quality()))),
    ('الكمبيوتر: الحلقات', pc('episodes', pop('episodes', episodes()))),
    ('الكمبيوتر: السيرفرات', pc('servers', pop('servers', servers()))),
    ('الكمبيوتر: المزيد (تحت زره)', pc('more', pop('more', more()))),
    ('الكمبيوتر: نهاية الحلقة', frame(next_card(), 'pc')),
]

CSS = (HERE / 'player.css').read_text()
html = f'''<!DOCTYPE html>
<html lang="ar" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>VANTARA — المشغّل</title><style>{CSS}</style></head><body><main class="doc">
<h1>المشغّل: نموذج 05</h1>
<p>نظيف وهادئ: أبيض على الصورة، بلا دوائر ولا كبسولات. الأزرار بأسمائها، وزر التشغيل مثلث العائلة بفراغ على شكله. الأقسام لوحة جانبية صلبة تنزلق بهدوء، والصورة تبقى ظاهرة. الترتيب كالأصل: الترجمة (اختيارها وضبطها)، والمسارات (الصوت فقط)، والجودة، والسرعة، والقفل، والحلقات، والسيرفرات، والمزيد. مسارات الترجمة باللغة أولًا، والعربية أولها.</p>
<h2>الجوال بالعرض</h2>
<div class="grid">{"".join(f'<figure><figcaption>{t}</figcaption>{x}</figure>' for t, x in PH)}</div>
<h2>الكمبيوتر</h2>
<div class="gridpc">{"".join(f'<figure><figcaption>{t}</figcaption>{x}</figure>' for t, x in PC)}</div>
</main>
<script>
document.querySelectorAll('.pop').forEach(pop => {{
  const pv = pop.closest('.pv'), k = pop.className.match(/pop-(\\w+)/)[1], btn = pv.querySelector(`[data-a="${{k}}"]`);
  if (!btn) return;
  const B = pv.getBoundingClientRect(), A = btn.getBoundingClientRect(), W = pop.getBoundingClientRect().width;
  pop.style.left = pop.style.right = 'auto';
  // الكمبيوتر (قرار المالك، 4 ديسمبر): كل ورقة بتصميمها نفسه في أقصى اليمين. الجوال: فوق زرها
  const right = pv.classList.contains('pc') ? 44 : Math.max(16, Math.min(B.width - W - 16, B.right - A.right));
  pop.style.right = right + 'px';
  if (k === 'more') {{ pop.style.top = (A.bottom - B.top + 10) + 'px'; pop.style.bottom = 'auto'; }}
  else {{ pop.style.bottom = (B.bottom - A.top + 12) + 'px'; pop.style.top = 'auto'; }}
}});
document.querySelectorAll('.seg2').forEach(g => g.addEventListener('click', e => {{
  const b = e.target.closest('button'); if (!b) return; g.querySelectorAll('button').forEach(x => x.classList.toggle('on', x === b));
}}));
document.querySelectorAll('.langs').forEach(g => g.addEventListener('click', e => {{
  const b = e.target.closest('button'); if (!b) return; g.querySelectorAll('button').forEach(x => x.classList.toggle('on', x === b));
}}));
</script></body></html>'''
(HERE / 'index.html').write_text(html)
print('ok')
