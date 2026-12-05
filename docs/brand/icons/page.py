"""يولّد index.html: مراجعة أيقونات دفعة 03."""
import json
from pathlib import Path
HERE = Path(__file__).parent
P = json.loads((HERE / 'paths.json').read_text())

def F(d, w):
    return f'<path d="{d}" fill="currentColor" stroke="currentColor" stroke-width="{w}" stroke-linejoin="round" stroke-linecap="round"/>'
# المعتمد سابقًا (دفعتا 01 و02)
OLD = {
    'home': ('الرئيسية', F('M4.75 10.4 12 5.6l7.25 4.8v7.1a2 2 0 0 1-2 2h-2.25v-2.25a2.75 2.75 0 0 0-5.5 0v2.25H6.75a2 2 0 0 1-2-2Z', 2)),
    'search': ('بحث', '<circle cx="11.25" cy="10" r="6" fill="none" stroke="currentColor" stroke-width="3.25"/><path d="M16.44 13.68 18.51 19.16A1.2 1.2 0 0 1 16.49 20.44L12.4 16.26Z" fill="currentColor" stroke="currentColor" stroke-width=".6" stroke-linejoin="round"/>'),
    'menu': ('قائمة', '<path d="M5 6.5h14.5M8.5 12h11M5 17.5h14.5" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round"/>'),
    'bell': ('تنبيهات', F('M6.25 10.5a5.75 5.75 0 0 1 11.5 0c0 4 1.75 5.75 1.75 5.75H4.5s1.75-1.75 1.75-5.75Z', 1.75) + F('M9.9 18.8a2.1 2.1 0 0 0 4.2 0Z', 1.2)),
    'heart': ('مفضلة', F('M12 19.25S4.75 15 4.75 9.85A3.85 3.85 0 0 1 12 8a3.85 3.85 0 0 1 7.25 1.85C19.25 15 12 19.25 12 19.25Z', 1.75)),
    'play': ('تشغيل', F('M8 6.6v10.8q0 1.6 1.35.74l8.3-5.28q1.35-.86 0-1.72l-8.3-5.28Q8 5 8 6.6Z', 1.5)),
}
def ic(k, size):
    if k in P:
        body = f'<path fill-rule="evenodd" fill="currentColor" d="{P[k]["d"]}"/>'
    else:
        body = OLD[k][1]
    return f'<svg width="{size}" height="{size}" viewBox="0 0 24 24" aria-hidden="true">{body}</svg>'
label = lambda k: P[k]['label'] if k in P else OLD[k][0]

def tiles(keys):
    return ''.join(f'<figure>{ic(k, 72)}<div class="sm">{ic(k, 24)}{ic(k, 18)}</div><figcaption>{label(k)}</figcaption></figure>' for k in keys)

owner = [k for k in P if P[k]['kind'] == 'owner']
new = [k for k in P if P[k]['kind'] == 'new']
nav = ['grid', 'anime', 'manga', 'cinema', 'library']
def bar(cls=''):
    return f'<div class="nav {cls}">' + ''.join(f'<span class="{"on" if i == 0 else ""}">{ic(k, 24)}<b>{label(k)}</b></span>' for i, k in enumerate(nav)) + '</div>'
def head(cls=''):
    return f'<div class="head {cls}">{ic("menu", 24)}<strong>VANTARA</strong><span>{ic("search", 24)}{ic("bell", 24)}{ic("user", 24)}</span></div>'

html = f'''<!DOCTYPE html>
<html lang="ar" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>VANTARA — الأيقونات: دفعة 03</title>
<style>
@font-face {{ font-family: 'Ref Arabic'; src: url('../../../apps/web/fonts/NotoSansArabic.var.woff2') format('woff2'); font-weight: 100 900; }}
@font-face {{ font-family: 'Ref Latin'; src: url('../../../apps/web/fonts/Inter-Latin.var.woff2') format('woff2'); font-weight: 100 900; }}
* {{ box-sizing: border-box; }}
body {{ margin: 0; background: #000; color: #ededed; font: 15px/1.6 'Ref Arabic', 'Ref Latin', sans-serif; }}
main {{ max-width: 1180px; margin: 0 auto; padding: 44px 32px 72px; }}
h1 {{ font-size: 28px; margin: 0 0 4px; }} h2 {{ font-size: 19px; margin: 40px 0 4px; }}
.sub {{ color: #9a9a9a; margin: 0 0 16px; max-width: 88ch; }}
.grid {{ display: grid; grid-template-columns: repeat(auto-fill, minmax(150px, 1fr)); gap: 12px; }}
figure {{ margin: 0; background: #0a0a0a; border: 1px solid #1e1e1e; border-radius: 16px; padding: 18px 10px 10px; color: #f2f2f2; display: flex; flex-direction: column; align-items: center; gap: 10px; }}
.sm {{ display: flex; gap: 14px; align-items: center; }}
figcaption {{ color: #8a8a8a; font-size: 13px; }}
.nav, .head {{ display: flex; justify-content: space-around; align-items: center; background: #111; border-radius: 22px; padding: 12px 8px; color: #8d8d8d; margin-top: 12px; }}
.nav span {{ display: flex; flex-direction: column; align-items: center; gap: 4px; font-size: 12px; }} .nav b {{ font-weight: 500; }}
.nav .on {{ color: #fff; }}
.head {{ justify-content: space-between; padding: 14px 18px; color: #f2f2f2; }} .head span {{ display: flex; gap: 18px; }}
.head strong {{ font: 800 13px 'Ref Latin'; letter-spacing: .24em; }}
.light {{ background: #f1f1f1; color: #777; }} .light.head, .light .on {{ color: #0b0b0b; }}
.mix {{ display: flex; flex-wrap: wrap; gap: 26px; justify-content: center; background: #0a0a0a; border: 1px solid #1e1e1e; border-radius: 16px; padding: 22px; color: #f2f2f2; }}
</style></head><body><main>
<h1>الأيقونات: دفعة 03</h1>
<p class="sub">المرجع أيقوناتك الثلاث. قواعدها: Solid ممتلئ، زوايا خارجية ناعمة كبيرة، والزاوية المواجهة لقطعة مجاورة صغيرة، وفراغ ثابت بين القطع بحواف متوازية، والأجسام قوس Λ مثل A في VANTARA بأطراف مقطوعة بميل، والطبقة الخلفية خط بعرض 2.</p>

<h2>أيقوناتك (إعادة رسم نظيفة)</h2>
<div class="grid">{tiles(owner)}</div>

<h2>الجديدة بقواعدك</h2>
<div class="grid">{tiles(new)}</div>

<h2>في الواجهة</h2>
{head()}{bar()}{head('light')}{bar('light')}

<h2>العائلة كاملة مع المعتمد سابقًا (البيت، البحث ب، القائمة ب، التنبيه، المفضلة، التشغيل)</h2>
<div class="mix">{''.join(ic(k, 32) for k in list(OLD) + owner + new)}</div>
</main></body></html>'''
(HERE / 'index.html').write_text(html)
print('ok')
