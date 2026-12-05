"""لوحة مراجعة مجموعات الأيقونات (family.json). التشغيل: python3 docs/brand/icons/review.py <group>"""
import json
import sys
from pathlib import Path
HERE = Path(__file__).parent
DATA = json.loads((HERE / 'family.json').read_text())
gid = sys.argv[1] if len(sys.argv) > 1 else 'nav'
G = DATA[gid]


def svg(d, size, cls=''):
    return f'<svg class="{cls}" width="{size}" height="{size}" viewBox="0 0 24 24" aria-hidden="true"><path fill-rule="evenodd" fill="currentColor" d="{d}"/></svg>'


def card(i):
    o = i['outline'] or i['solid']
    small = ''.join(svg(o, s) for s in (16, 20, 24, 32))
    tag = '<em>للمالك</em>' if i['owner'] else ''
    return (f'<figure><div class="big"><span>{svg(i["solid"], 84)}<small>صلبة</small></span><span>{svg(o, 84)}<small>خطية</small></span></div>'
            f'<div class="sm">{small}</div><figcaption>{i["label"]} {tag}<code>{i["key"]}</code></figcaption></figure>')


by = {i['key']: i for i in G['icons']}
side_items = [('home', 'الرئيسية'), ('library', 'مكتبتي'), ('discover', 'اكتشف'), ('search', 'البحث'), ('sections', 'الأقسام'), ('apps', 'الإضافات')]
side = ''.join(f'<button class="{"on" if k == "library" else ""}">{svg(by[k]["solid"] if k == "library" else (by[k]["outline"] or by[k]["solid"]), 22)}<span>{t}</span></button>' for k, t in side_items)
addons = ''.join(f'<div class="ad"><b class="lg">{n[0]}</b><span><strong>{n}</strong><small>{s}</small></span><button class="pinb{" on" if p else ""}">{svg(by["pin"]["solid"] if p else by["pin"]["outline"], 22)}</button></div>'
                 for n, s, p in [('Asura', 'مانجا · 1,240 عمل', True), ('Kitsune', 'أنمي · سيرفرات تورنت', True), ('Cinemeta', 'سينما · كتالوج', False)])
top = (f'<div class="topbar">{svg(by["sidebar"]["solid"], 22)}<b>مكتبتي</b><span class="sp"></span>{svg(by["search"]["outline"], 22)}{svg(by["more"]["solid"], 22)}</div>'
       f'<div class="crumbs">{svg(by["back"]["solid"], 18)}<span>رجوع</span><span class="sp"></span><span>الكل</span>{svg(by["expand"]["solid"], 16)}{svg(by["close"]["solid"], 18)}</div>')

html = f'''<!DOCTYPE html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><title>VANTARA — أيقونات: {G["title"]}</title><style>
@font-face {{ font-family: 'Ref Arabic'; src: url('../../../apps/web/fonts/NotoSansArabic.var.woff2') format('woff2'); font-weight: 100 900; }}
@font-face {{ font-family: 'Ref Latin'; src: url('../../../apps/web/fonts/Inter-Latin.var.woff2') format('woff2'); font-weight: 100 900; }}
body {{ margin: 0; background: #000; color: #f2f2f2; font: 15px/1.5 'Ref Arabic', 'Ref Latin', sans-serif; }} main {{ padding: 36px; }}
h1 {{ margin: 0 0 4px; font-size: 26px; }} .st {{ font-style: normal; font-size: 12px; color: #0a0a0a; background: #f2f2f2; border-radius: 7px; padding: 2px 9px; margin-inline-start: 8px; }}
p.n {{ color: #8a8a8a; margin: 0 0 22px; max-width: 110ch; }} h2 {{ font-size: 17px; color: #bdbdbd; margin: 30px 0 12px; }}
.grid {{ display: grid; grid-template-columns: repeat(7, 1fr); gap: 14px; }}
figure {{ margin: 0; background: #0b0b0b; border-radius: 18px; padding: 14px 12px 10px; }}
.big {{ display: flex; justify-content: space-around; }} .big span {{ display: flex; flex-direction: column; align-items: center; gap: 2px; }} .big small {{ color: #5e5e5e; font-size: 11px; }}
.sm {{ display: flex; align-items: center; justify-content: center; gap: 12px; margin: 10px 0 6px; color: #cfcfcf; }}
figcaption {{ text-align: center; font-weight: 700; display: flex; flex-direction: column; align-items: center; }} figcaption code {{ color: #6a6a6a; font: 11px 'Ref Latin', monospace; }} figcaption em {{ font-style: normal; color: #9a9a9a; font-size: 11px; }}
.ctx {{ display: flex; gap: 24px; align-items: flex-start; flex-wrap: wrap; }}
.side {{ width: 260px; background: #0a0a0a; border-radius: 18px; padding: 12px; display: flex; flex-direction: column; gap: 2px; }}
.side button {{ all: unset; display: flex; align-items: center; gap: 12px; height: 44px; padding: 0 12px; border-radius: 12px; color: #9a9a9a; font-weight: 600; }} .side .on {{ background: #171717; color: #fff; }}
.addons {{ width: 380px; background: #0a0a0a; border-radius: 18px; padding: 8px 12px; }}
.ad {{ display: flex; align-items: center; gap: 12px; padding: 10px 2px; }} .ad + .ad {{ border-top: 1px solid #161616; }}
.lg {{ width: 40px; height: 40px; border-radius: 11px; background: #1a1a1a; display: grid; place-items: center; font: 800 16px 'Ref Latin'; }}
.ad span {{ flex: 1; display: flex; flex-direction: column; }} .ad small {{ color: #7a7a7a; }}
.pinb {{ all: unset; cursor: pointer; width: 40px; height: 40px; display: grid; place-items: center; color: #6a6a6a; }} .pinb.on {{ color: #fff; }}
.pinb.on svg {{ animation: pinIn .5s cubic-bezier(.3,1.6,.5,1) both; }}
@keyframes pinIn {{ 0% {{ transform: translate(3px,-4px) rotate(-12deg); }} 60% {{ transform: translate(-1px,1px) rotate(3deg); }} 100% {{ transform: none; }} }}
.bars {{ width: 420px; display: flex; flex-direction: column; gap: 10px; }}
.topbar, .crumbs {{ display: flex; align-items: center; gap: 14px; background: #0a0a0a; border-radius: 16px; padding: 12px 16px; }} .sp {{ flex: 1; }} .topbar b {{ font-size: 18px; }}
.crumbs {{ color: #cfcfcf; font-weight: 600; font-size: 14px; }}
</style></head><body><main>
<h1>الأيقونات: {G["title"]} <em class="st">قيد المراجعة</em></h1>
<p class="n">الأقسام والمكتبة متتبَّعتان من صورتي المالك بالضبط. الصلبة للمختار، والخطية لغير المختار، وكلها بسمك حافة واحد. المقاسات الصغيرة: 16 و20 و24 و32.</p>
<div class="grid">{"".join(card(i) for i in G["icons"])}</div>
<h2>في سياقها</h2>
<div class="ctx"><div class="side">{side}</div><div class="addons">{addons}</div><div class="bars">{top}</div></div>
</main></body></html>'''
(HERE / f'review-{gid}.html').write_text(html)
print('ok')
