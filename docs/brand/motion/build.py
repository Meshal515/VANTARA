"""لوحة عرض نظام الحركة (قيد المراجعة). كل مشهد حركة WAAPI حقيقية تُلتقط إطارًا إطارًا بـcapture.mjs.
التشغيل: python3 docs/brand/motion/build.py
"""
import json
from pathlib import Path
B = Path(__file__).parent.parent
HERE = Path(__file__).parent
EPS = json.loads((B / 'player/eps.json').read_text())
P = json.loads((B / 'icons/paths.json').read_text())
for g in json.loads((B / 'icons/family.json').read_text()).values():
    for i in g['icons']:
        P.setdefault(i['key'], {'d': i['solid']})
S = json.loads((B / 'icons/seek.json').read_text())['b']
VID = EPS[6]['img']


def ic(k, size=22):
    return f'<svg width="{size}" height="{size}" viewBox="0 0 24 24"><path fill-rule="evenodd" fill="currentColor" d="{P[k]["d"]}"/></svg>'


def gap(d, size):
    return (f'<svg width="{size}" height="{size}" viewBox="-2.5 -2.5 29 29"><path d="{d}" fill="#f2f2f2" stroke="#000" stroke-opacity=".55" '
            'stroke-width="3" stroke-linejoin="round" paint-order="stroke" fill-rule="evenodd"/></svg>')


# شريط الوقت المقسّم: المقدمة 1:30–3:00، والنهاية 21:40–23:10 من 24 دقيقة
SEGS = [(0, 6.25, ''), (6.25, 12.5, 'المقدمة'), (12.5, 90.3, ''), (90.3, 96.5, 'النهاية'), (96.5, 100, '')]
PLAYED, BUF = 54, 72


def timeline(hover=False):
    parts = []
    for a, b, name in SEGS:
        fill = max(0, min(PLAYED, b) - a) / (b - a) * 100
        buf = max(0, min(BUF, b) - a) / (b - a) * 100
        parts.append(f'<span class="sg{" ch" if name else ""}" style="flex:{b - a}"><i class="bf" style="width:{buf:.1f}%"></i><i class="pl" style="width:{fill:.1f}%"></i></span>')
    tip = (f'<span class="tip" style="left:{PLAYED}%"><img src="{EPS[6]["img"]}"><b dir="ltr">12:58</b></span>') if hover else ''
    return f'<div class="tl{" hv" if hover else ""}"><span class="t" dir="ltr">12:58</span><div class="bar">{"".join(parts)}<b class="kn" style="left:{PLAYED}%"></b>{tip}</div><span class="t" dir="ltr">-11:02</span></div>'


def controls(hover=False, skip=True):
    right = [('cc', 'الترجمة'), ('audio', 'المسارات'), ('speed', 'السرعة'), ('lock', 'القفل')]
    left = [('server', 'السيرفرات'), ('episodes', 'الحلقات'), ('nexttrack', 'التالية')]
    r = '<button class="ac"><span class="qb">HD</span><span>الجودة</span></button>' + ''.join(f'<button class="ac" data-a="{i}">{ic(i, 20)}<span>{t}</span></button>' for i, t in right)
    l = ''.join(f'<button class="ac" data-a="{i}">{ic(i, 20)}<span>{t}</span></button>' for i, t in left)
    sk = '<button class="skip"><i></i><span>تخطَّ المقدمة</span></button>' if skip else ''
    return (f'<div class="top"><button class="back">{ic("back", 22)}<span>رجوع</span></button><span class="ttl"><b dir="ltr">JUJUTSU KAISEN</b><small>الحلقة 7 · <bdi dir="ltr">Assault</bdi></small></span>'
            f'<span class="topl"><button class="ib">{ic("camera", 22)}</button><button class="ib">{ic("fit", 22)}</button><button class="ib">{ic("more", 22)}</button></span></div>'
            f'<div class="mid"><button class="sk" data-k="back">{gap(S["back"], 56)}<em>10</em></button><button class="pp">{gap(P["pause"]["d"], 76)}</button>'
            f'<button class="sk" data-k="fwd">{gap(S["fwd"], 56)}<em>10</em></button></div>'
            f'<div class="bot">{sk}{timeline(hover)}<div class="acts"><div class="g">{r}</div><div class="g">{l}</div></div></div>')


def panel():
    """قائمة الترجمة كما اعتمدها المالك: «اختيار الترجمة» و«الضبط»، واللغات عمود (العربية أولًا)، ثم ترجمات اللغة المختارة."""
    langs = [('العربية', 3), ('الإنجليزية', 2), ('الإسبانية', 1), ('الفرنسية', 1), ('اليابانية', 1)]
    col = ''.join(f'<button class="lg{" on" if i == 0 else ""}">{n}<em>{c}</em></button>' for i, (n, c) in enumerate(langs)) + '<button class="lg off">إيقاف</button>'
    rows = ''.join(f'<button class="rw{" on" if i == 0 else ""}"><span class="tx"><strong>{a}</strong><small>{b}</small></span><span class="ck">{"✓" if i == 0 else ""}</span></button>'
                   for i, (a, b) in enumerate([('العربية', 'من الفيديو'), ('العربية', 'إضافية · ترجمة المجتمع'), ('العربية اللبنانية', 'إضافية · OSN+')]))
    return (f'<aside class="pn sideR" data-anim="panel"><header><h2>الترجمة</h2><div class="seg2"><button class="on">اختيار الترجمة</button><button>الضبط</button></div></header>'
            f'<div class="two"><div class="langs">{col}</div><div class="lst">{rows}</div></div></aside>')


SCENES = [
    ('player-idle', 'المشغّل: الأدوات تظهر (200ms تلاشٍ وانزلاق 8px)', f'<div class="pv" data-anim="controls"><img class="vid" src="{VID}"><span class="scrim"></span>{controls()}</div>', 360),
    ('timeline', 'شريط الوقت المقسّم: يتضخم من 4 إلى 8px عند المرور، وتظهر المعاينة', f'<div class="pv" data-anim="hover"><img class="vid" src="{VID}"><span class="scrim"></span>{controls(hover=True)}</div>', 300),
    ('panel', 'قائمة الترجمة من جهة زرها: 360ms دخول، والعناصر تتتابع 30ms', f'<div class="pv dim"><img class="vid" src="{VID}"><span class="scrim"></span>{panel()}</div>', 480),
    ('seek', 'الضغط على التقديم: السهم يدور ربع دورة، و«+10» يطفو ويتلاشى', f'<div class="pv" data-anim="seek"><img class="vid" src="{VID}"><span class="scrim"></span>{controls(skip=False)}<span class="plus" dir="ltr">+10</span></div>', 480),
]
SECTION = ('section', 'تبديل الأقسام الجديد: الشريط ثابت، القسمان يتحركان معًا 420ms، ولا شريحة باقية',
           '<div class="sec" data-anim="section"><div class="lane"><img class="old" src="before-old.png"><img class="new" src="before-new.png"></div>'
           '<i class="cht old-top"></i><i class="cht new-top"></i><i class="chb"></i></div>', 480)

CSS = (HERE / 'motion.css').read_text()
cards = ''.join(f'<section class="scene" id="{k}" data-dur="{d}"><h2>{t}</h2>{h}</section>' for k, t, h, d in SCENES + [SECTION])
html = f'''<!DOCTYPE html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><title>VANTARA — نظام الحركة</title><style>{CSS}</style></head>
<body><main><h1>نظام الحركة الموحّد <em class="st">قيد المراجعة</em></h1>{cards}</main>
<script src="motion.js"></script></body></html>'''
(HERE / 'index.html').write_text(html)
print('ok')
