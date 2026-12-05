"""يولّد index.html (لوحة المراجعة) وملفات SVG النهائية من paths.json."""
import json
from pathlib import Path
HERE = Path(__file__).parent
P = json.loads((HERE / 'paths.json').read_text())
K = 4
LINE_GAP = 46          # بين أسفل ذيل الراء ورأس الإنجليزي (كان 29)

def g(p, x=0, y=0):
    return (f'<g transform="translate({x:.1f} {y:.1f}) scale({1/K}) translate(0 {p["tr"][1]:.0f}) scale(.1 -.1)">'
            f'<path d="{p["d"]}"/></g>')

def lockup(lat):
    ar, la = P['ar'], P[lat]
    W = max(ar['w'], la['w'])
    H = ar['h'] + LINE_GAP + la['h']
    body = g(ar, (W - ar['w']) / 2, 0) + g(la, (W - la['w']) / 2, ar['h'] + LINE_GAP)
    return W, H, body

def svg(W, H, body, fill='#fff', title='فانتارا VANTARA'):
    return (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {W:.0f} {H:.0f}" fill="{fill}">'
            f'<title>{title}</title>{body}</svg>')

out = {}
for key in ('lat', 'latB'):
    out[key] = lockup(key)
files = {
    'vantara-wordmark.svg': svg(*out['lat']),
    'vantara-wordmark-black.svg': svg(*out['lat'], fill='#000'),
    'vantara-wordmark-ar.svg': svg(P['ar']['w'], P['ar']['h'], g(P['ar']), title='فانتارا'),
    'vantara-wordmark-en.svg': svg(P['lat']['w'], P['lat']['h'], g(P['lat']), title='VANTARA'),
    'vantara-wordmark-option-b.svg': svg(*out['latB']),
}
for n, s in files.items():
    (HERE / n).write_text(s)

def inline(key, h, color='currentColor'):
    W, H, body = out[key]
    return f'<svg viewBox="0 0 {W:.0f} {H:.0f}" style="height:auto;width:min(100%,{h*3.14:.0f}px)" fill="{color}" aria-label="فانتارا VANTARA">{body}</svg>'

html = f'''<!DOCTYPE html>
<html lang="ar" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>VANTARA — الشعار النصي: مراجعة 01</title>
<style>
@font-face {{ font-family: 'Ref Arabic'; src: url('../../../apps/web/fonts/NotoSansArabic.var.woff2') format('woff2'); font-weight: 100 900; }}
@font-face {{ font-family: 'Ref Latin'; src: url('../../../apps/web/fonts/Inter-Latin.var.woff2') format('woff2'); font-weight: 100 900; }}
* {{ box-sizing: border-box; }}
body {{ margin: 0; background: #000; color: #ededed; font: 15px/1.6 'Ref Arabic', 'Ref Latin', sans-serif; }}
main {{ max-width: 1240px; margin: 0 auto; padding: 44px 32px 72px; }}
h1 {{ font-size: 28px; margin: 0 0 4px; }} h2 {{ font-size: 19px; margin: 44px 0 4px; }}
.sub {{ color: #9a9a9a; margin: 0 0 18px; max-width: 86ch; }}
.pair {{ display: grid; grid-template-columns: minmax(0,1fr) minmax(0,1fr); gap: 14px; }}
.card svg, .card img {{ max-width: 100%; }} .lock svg {{ min-width: 0; flex: 1 1 auto; }}
.card {{ background: #050505; border: 1px solid #1f1f1f; border-radius: 18px; padding: 36px 28px 18px; color: #f2f2f2; display: flex; flex-direction: column; align-items: center; gap: 18px; }}
.card.light {{ background: #f3f3f3; color: #0a0a0a; border-color: #ddd; }}
.card img.src {{ height: auto; width: 100%; }}
.card p {{ margin: 0; color: #8a8a8a; font-size: 13px; text-align: center; }}
.lock {{ display: flex; align-items: center; gap: 34px; }} .lock img {{ height: 190px; }}
.row {{ display: flex; flex-wrap: wrap; gap: 40px; align-items: flex-end; justify-content: center; }}
.row > div {{ display: flex; flex-direction: column; align-items: center; }}
.row small {{ display: block; color: #777; font: 11px 'Ref Latin'; text-align: center; margin-top: 6px; }}
</style></head><body><main>
<h1>الشعار النصي: مراجعة 01</h1>
<p class="sub">من صورتك كما هي. العربي بلا مط: قص خفيف من كشيدة التاء (106 ← 78) ومن رأس الفاء (128 ← 120). الإنجليزي: الحواف كما هي تمامًا، تثقيل خفيف، والحروف منفصلة بتباعد ثابت.</p>

<div class="pair">
  <div class="card"><img class="src" src="source.png" alt=""><p>الأصل (صورتك)</p></div>
  <div class="card">{inline('lat', 210)}<p>المعدّل (أ): الحروف تتجاور بميلها بمسافة صافية ثابتة لا تلمس</p></div>
</div>

<h2>بديل التباعد</h2>
<p class="sub">(أ) الميل يجاور الميل بمسافة ثابتة. (ب) لا يدخل أي حرف تحت حرف إطلاقًا، والكلمة أعرض.</p>
<div class="pair">
  <div class="card">{inline('lat', 190)}<p>(أ)</p></div>
  <div class="card">{inline('latB', 190)}<p>(ب)</p></div>
</div>

<h2>مع الحصان</h2>
<div class="card"><div class="lock"><img src="../logo/vantara-F-white/vantara-F-white-mark.svg" alt="">{inline('lat', 170)}</div></div>

<h2>على فاتح</h2>
<div class="card light">{inline('lat', 170)}</div>

<h2>الأحجام</h2>
<div class="card"><div class="row">{''.join(f'<div>{inline("lat", h)}<small>{h}px</small></div>' for h in (120, 64, 36, 22))}</div></div>
</main></body></html>'''
(HERE / 'index.html').write_text(html)
print('ok', {k: (round(v[0]), round(v[1])) for k, v in out.items()})
