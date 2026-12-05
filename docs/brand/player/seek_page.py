"""صفحة مقارنة سهمي التقديم والرجوع داخل المشغّل. التشغيل: python3 docs/brand/player/seek_page.py"""
import json
from pathlib import Path
B = Path(__file__).parent.parent
S = json.loads((B / 'icons/seek.json').read_text())
P = json.loads((B / 'icons/paths.json').read_text())
VID = json.loads((B / 'player/eps.json').read_text())[6]['img']


def ico(d, size):
    return (f'<svg width="{size}" height="{size}" viewBox="-2.5 -2.5 29 29"><path d="{d}" fill="#f2f2f2" stroke="#000" stroke-opacity=".55" '
            'stroke-width="3" stroke-linejoin="round" paint-order="stroke"/></svg>')


names = {'a': 'أ: حلقة مفتوحة والرقم في داخلها', 'b': 'ب: تفسيري لرسمتك، ذيل ينعطف في حلقة', 'c': 'ج: سهمان مثلثان صلبان، والرقم تحتهما'}
rows = ''
for k, v in S.items():
    cls = 'sk' if k == 'c' else 'sk in'
    lab = '<em>10</em>' if k == 'c' else '<i>10</i>'
    size = 54 if k == 'c' else 62
    back, fwd = f'<span class="{cls}">{ico(v["back"], size)}{lab}</span>', f'<span class="{cls}">{ico(v["fwd"], size)}{lab}</span>'
    big = (f'<div class="big"><span><svg viewBox="0 0 24 24" width="110"><path d="{v["fwd"]}" fill="#f2f2f2"/></svg><small>تقديم</small></span>'
           f'<span><svg viewBox="0 0 24 24" width="110"><path d="{v["back"]}" fill="#f2f2f2"/></svg><small>رجوع</small></span></div>')
    rows += (f'<section><h2>{names[k]}</h2><div class="r">{big}<div class="pv"><img src="{VID}"><span class="sc"></span>'
             f'<div class="mid">{back}<span class="pp">{ico(P["pause"]["d"], 80)}</span>{fwd}</div>'
             f'<div class="tl"><span>12:40</span><div class="bar"><i></i><b></b></div><span>-10:58</span></div></div></div></section>')
html = f'''<!DOCTYPE html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><title>سهما التقديم والرجوع</title><style>
@font-face {{ font-family: 'Ref Arabic'; src: url('../../../apps/web/fonts/NotoSansArabic.var.woff2') format('woff2'); }}
@font-face {{ font-family: 'Inter'; src: url('../../../apps/web/fonts/Inter-Latin.var.woff2') format('woff2'); font-weight: 100 900; }}
body {{ margin:0; background:#000; color:#f2f2f2; font:15px/1.5 'Ref Arabic', Inter, sans-serif; }} main {{ padding:32px; }}
h1 {{ margin:0 0 4px; font-size:26px; }} p {{ color:#8a8a8a; margin:0 0 10px; }} h2 {{ font-size:17px; margin:28px 0 10px; color:#cfcfcf; }}
.r {{ display:flex; gap:24px; align-items:center; }} .big {{ display:flex; gap:22px; background:#0b0b0b; border-radius:18px; padding:16px 20px; }}
.big span {{ display:flex; flex-direction:column; align-items:center; }} .big small {{ color:#8a8a8a; font-size:13px; }}
.pv {{ position:relative; width:844px; height:390px; border-radius:22px; overflow:hidden; }} .pv img {{ position:absolute; inset:0; width:100%; height:100%; object-fit:cover; }}
.sc {{ position:absolute; inset:0; background:linear-gradient(rgba(0,0,0,.5),transparent 30%,transparent 60%,rgba(0,0,0,.75)); }}
.mid {{ position:absolute; inset:0; direction:ltr; display:flex; align-items:center; justify-content:center; gap:64px; }}
.sk {{ position:relative; display:flex; flex-direction:column; align-items:center; }} .sk em {{ font:800 13px Inter; font-style:normal; margin-top:-4px; }}
.sk.in i {{ position:absolute; inset:0; display:grid; place-items:center; font:800 14px Inter; font-style:normal; padding-top:5px; }}
.tl {{ position:absolute; bottom:22px; left:24px; right:24px; direction:ltr; display:flex; align-items:center; gap:14px; font:700 13px Inter; }}
.bar {{ flex:1; height:4px; border-radius:2px; background:rgba(255,255,255,.25); position:relative; }} .bar i {{ position:absolute; left:0; top:0; bottom:0; width:54%; background:#f2f2f2; border-radius:2px; }} .bar b {{ position:absolute; left:54%; top:50%; width:14px; height:14px; margin:-7px; border-radius:50%; background:#f2f2f2; }}
</style></head><body><main><h1>سهما التقديم والرجوع <em style="font-style:normal;font-size:12px;background:#f2f2f2;color:#000;border-radius:7px;padding:2px 9px">قيد المراجعة</em></h1>
<p>الشريط من اليسار إلى اليمين كالأصل: الرجوع يسار وسهمه يشير لليسار، والتقديم يمين وسهمه يشير لليمين. ثلاثة اتجاهات مرسومة من جديد بالكامل.</p>{rows}</main></body></html>'''
(B / 'player/seek-options.html').write_text(html)
print('ok')
