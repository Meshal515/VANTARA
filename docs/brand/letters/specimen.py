"""يولّد batch-01.html: الحروف العربية المنفصلة واللاتينية الكبيرة."""
import json
from pathlib import Path
from shapely.geometry import MultiPolygon
from glyphs import AR, LAT, build, CAP, AH, DSC

HERE = Path(__file__).parent


def d_of(g, dx=0):
    polys = g.geoms if isinstance(g, MultiPolygon) else [g]
    out = []
    for p in polys:
        for ring in [p.exterior, *p.interiors]:
            c = list(ring.coords)[:-1]
            out.append('M' + 'L'.join(f'{x - dx:.1f} {-y:.1f}' for x, y in c) + 'Z')
    return ''.join(out)


def cell(name, g, top, bot, w=None):
    x0, _, x1, _ = g.bounds
    gw = x1 - x0
    W = w or max(gw + 80, 260)
    pad = (W - gw) / 2
    guides = ''.join(f'<line x1="0" x2="{W:.0f}" y1="{-y}" y2="{-y}" class="gd"/>' for y in (0,))
    return (f'<figure><svg viewBox="0 {-top} {W:.0f} {top - bot}">{guides}'
            f'<path d="{d_of(g, x0 - pad)}"/></svg><figcaption>{name}</figcaption></figure>')


ar = {k: build(*v) for k, v in AR().items()}
lat = {k: build(v) for k, v in LAT().items()}


def word(text, gap=24):
    x, ds = 0, []
    for ch in text:
        if ch == ' ':
            x += 70
            continue
        g = lat[ch]
        x0, _, x1, _ = g.bounds
        ds.append(d_of(g, x0 - x))
        x += (x1 - x0) + gap
    return f'<svg viewBox="-10 {-CAP - 10} {x + 10:.0f} {CAP + 20}" class="w"><path d="{"".join(ds)}"/></svg>'


src = json.loads((HERE.parent / 'wordmark' / 'paths.json').read_text())
p = src['lat']
src_svg = (f'<svg viewBox="0 0 {p["w"]:.0f} {p["h"]:.0f}" class="w"><g transform="scale(.25) translate(0 {p["tr"][1]:.0f}) scale(.1 -.1)">'
           f'<path d="{p["d"]}"/></g></svg>')

html = f'''<!DOCTYPE html>
<html lang="ar" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>VANTARA — الحروف: دفعة 01</title>
<style>
@font-face {{ font-family: 'Ref Arabic'; src: url('../../../apps/web/fonts/NotoSansArabic.var.woff2') format('woff2'); font-weight: 100 900; }}
@font-face {{ font-family: 'Ref Latin'; src: url('../../../apps/web/fonts/Inter-Latin.var.woff2') format('woff2'); font-weight: 100 900; }}
* {{ box-sizing: border-box; }}
body {{ margin: 0; background: #000; color: #ededed; font: 15px/1.6 'Ref Arabic', 'Ref Latin', sans-serif; }}
main {{ max-width: 1240px; margin: 0 auto; padding: 44px 32px 72px; }}
h1 {{ font-size: 28px; margin: 0 0 4px; }} h2 {{ font-size: 19px; margin: 40px 0 4px; }}
.sub {{ color: #9a9a9a; margin: 0 0 16px; max-width: 90ch; }}
.grid {{ display: grid; grid-template-columns: repeat(auto-fill, minmax(128px, 1fr)); gap: 10px; }}
figure {{ margin: 0; background: #070707; border: 1px solid #1c1c1c; border-radius: 12px; padding: 12px 8px 6px; color: #f2f2f2; }}
figure svg {{ width: 100%; height: 120px; fill: currentColor; }}
figcaption {{ text-align: center; color: #777; font-size: 13px; }}
.gd {{ stroke: #ff5a3c; stroke-width: 2; opacity: .45; }}
.stage {{ background: #050505; border: 1px solid #1f1f1f; border-radius: 18px; padding: 28px; display: flex; flex-direction: column; gap: 22px; align-items: center; color: #f2f2f2; }}
.w {{ height: 70px; width: auto; max-width: 100%; fill: currentColor; }}
.cmp {{ display: grid; grid-template-columns: 1fr 1fr; gap: 14px; }} .cmp p {{ color: #777; margin: 0; font-size: 13px; }}
</style></head><body><main>
<h1>الحروف: دفعة 01</h1>
<p class="sub">كل حرف مشتق من الشعار النصي المعتمد: الساق 40، السن 107، الألف 162، والنقطة دائرة 39. الزاوية العليا اليسرى ناعمة واليمنى حادة، والأطراف السفلية ناعمة، والميل في اللاتيني 32.5°. هذه الدفعة للأشكال المنفصلة العربية والكبيرة اللاتينية؛ أشكال البداية والوسط والنهاية والصغيرة اللاتينية بعد اعتماد روح هذه.</p>

<h2>العربي: الأشكال المنفصلة</h2>
<div class="grid">{''.join(cell(k, g, 220, -150) for k, g in ar.items())}</div>

<h2>اللاتيني: الكبيرة</h2>
<div class="grid" dir="ltr">{''.join(cell(k, g, 150, -30) for k, g in lat.items())}</div>

<h2>المعايرة: حروفي مقابل الشعار</h2>
<p class="sub">الأعلى من الشعار المعتمد، والأسفل مبني من هذه الحروف. الهدف أن يكونا من العائلة نفسها.</p>
<div class="stage" dir="ltr">{src_svg}{word("VANTARA")}</div>

<h2>كلمات</h2>
<div class="stage" dir="ltr">{word("ANIME MANGA")}{word("CINEMA LIBRARY")}{word("WATCH QUEUE")}{word("FOX JUMPS")}</div>
</main></body></html>'''
(HERE / 'batch-01.html').write_text(html)
print('ok', len(ar), len(lat))
