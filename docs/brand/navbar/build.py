"""نموذج شريط التنقل السفلي للجوال (للمراجعة، لا يمس التطبيق).
python3 docs/brand/navbar/build.py  → index.html (تفاعلي: اضغط زر القسم في المنتصف)
"""
import sys
from pathlib import Path
HERE = Path(__file__).parent
sys.path.insert(0, str(HERE.parent / 'icons'))
from page import OLD, P  # noqa: E402


def ic(k, size=24):
    body = f'<path fill-rule="evenodd" fill="currentColor" d="{P[k]["d"]}"/>' if k in P else OLD[k][1]
    return f'<svg width="{size}" height="{size}" viewBox="0 0 24 24" aria-hidden="true">{body}</svg>'


# ألوان الأقسام مثال فقط: في التطبيق هي ما يختاره المستخدم في المظهر
SEC = {'anime': ('أنمي', '#4c8dff'), 'manga': ('مانجا', '#a36bff'), 'cinema': ('سينما', '#ff4d5e')}
ORDER = ['anime', 'manga', 'cinema']


def bar(cur='anime', active='home', open_=False, pid='', small=False):
    tab = lambda k, label, icon: (f'<button class="tab{" on" if active == k else ""}" data-tab="{k}">{icon}<span class="lb">{label}</span></button>')
    lines = ''.join(f'<i class="{"on" if s == cur else ""}" style="--c:{SEC[s][1]}"></i>' for s in ORDER)
    switch = (f'<button class="sw" data-open style="--c:{SEC[cur][1]}" aria-label="بدّل القسم: {SEC[cur][0]}">'
              f'<span class="sq">{ic(cur, 24)}</span><span class="ln">{lines}</span></button>')
    avatar = '<span class="av"></span>'
    nav = (f'<div class="nav">{tab("home", "الرئيسية", ic("home"))}{tab("search", "بحث", ic("search"))}{switch}'
           f'{tab("library", "المكتبة", ic("library"))}{tab("me", "حسابي", avatar)}</div>')
    segs = '<div class="segs">' + ''.join(
        f'<button class="seg{" on" if s == cur else ""}" data-sec="{s}" style="--c:{SEC[s][1]};--i:{i}">{ic(s, 28)}<span>{SEC[s][0]}</span></button>'
        for i, s in enumerate(ORDER)) + '</div>'
    return f'<div class="dock{" open" if open_ else ""}{" min" if small else ""}" id="{pid}">{nav}{segs}</div>'


def phone(cap, scroll=False, n=6, **kw):
    cards = ''.join('<div class="c"></div>' for _ in range(n))
    return (f'<figure><div class="ph{" scroll" if scroll else ""}"><div class="feed"><h3>رائج الآن</h3><div class="g">{cards}</div></div>'
            f'<div class="scrim"></div>{bar(**kw)}</div><figcaption>{cap}</figcaption></figure>')


CSS = '''
@font-face { font-family: 'Ref Arabic'; src: url('../../../apps/web/fonts/NotoSansArabic.var.woff2') format('woff2'); font-weight: 100 900; }
* { box-sizing: border-box; }
body { margin: 0; background: #000; color: #ededed; font: 15px/1.6 'Ref Arabic', sans-serif; }
main { max-width: 1320px; margin: 0 auto; padding: 44px 32px 72px; }
h1 { font-size: 28px; margin: 0 0 4px; } h2 { font-size: 19px; margin: 40px 0 4px; }
.sub { color: #9a9a9a; margin: 0 0 18px; max-width: 92ch; }
.row { display: flex; gap: 22px; flex-wrap: wrap; }
figure { margin: 0; } figcaption { color: #8a8a8a; font-size: 13px; text-align: center; margin-top: 8px; }
.ph { width: 390px; height: 560px; border-radius: 34px; border: 1px solid #222; overflow: hidden; position: relative; background: #000; }
.feed { padding: 20px 18px; } .feed h3 { margin: 0 0 12px; font-size: 18px; }
.g { display: grid; grid-template-columns: repeat(3, 1fr); gap: 10px; }
.c { aspect-ratio: 2/3; border-radius: 12px; background: linear-gradient(165deg, #2a2a2a, #121212); }
.scrim { position: absolute; inset: 0; background: rgba(0,0,0,.5); opacity: 0; transition: opacity .3s; pointer-events: none; }
.ph:has(.dock.open) .scrim { opacity: 1; }

/* ═══ الشريط ═══ */
.dock { position: absolute; inset: auto 14px 18px; height: 72px; border-radius: 36px; background: #181818; border: 1px solid rgba(255,255,255,.07);
  transition: height .42s cubic-bezier(.2,.8,.2,1), bottom .42s cubic-bezier(.2,.8,.2,1), border-radius .42s cubic-bezier(.2,.8,.2,1);
  box-shadow: 0 18px 40px rgba(0,0,0,.55), inset 0 1px 0 rgba(255,255,255,.05); }
.nav, .segs { position: absolute; inset: 0; display: grid; align-items: center; padding: 0 6px;
  transition: opacity .28s cubic-bezier(.2,.8,.2,1), transform .4s cubic-bezier(.2,.8,.2,1); }
.nav { grid-template-columns: repeat(5, 1fr); }
.segs { grid-template-columns: repeat(3, 1fr); gap: 6px; opacity: 0; transform: scale(.86); pointer-events: none; }
.dock.open .nav { opacity: 0; transform: scale(1.08); pointer-events: none; }
.dock.open .segs { opacity: 1; transform: none; pointer-events: auto; }
button { all: unset; cursor: pointer; -webkit-tap-highlight-color: transparent; }
.tab { height: 60px; transition: height .42s cubic-bezier(.2,.8,.2,1), gap .42s cubic-bezier(.2,.8,.2,1); border-radius: 30px; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 3px; color: #8b8b8b; font-size: 11px; font-weight: 600; }
.tab.on { background: #2b2b2b; color: #fff; }
.av { width: 26px; height: 26px; border-radius: 50%; background: conic-gradient(from 200deg, #ff9a3c, #c2412d, #2f5bd3, #ff9a3c); box-shadow: 0 0 0 2px #181818, 0 0 0 3.5px #6b6b6b; }
.tab.on .av { box-shadow: 0 0 0 2px #2b2b2b, 0 0 0 3.5px #fff; }
/* زر القسم: أيقونة القسم الحالي بلونه، وتحتها ثلاثة خطوط تقول إن هناك ثلاثة */
.sw { display: flex; flex-direction: column; align-items: center; gap: 6px; justify-self: center; }
.sq { width: 50px; height: 34px; display: grid; place-items: center; color: var(--c); }
.sq svg { width: 28px; height: 28px; }
.ln { display: flex; gap: 3px; } .ln i { width: 6px; height: 3px; border-radius: 2px; background: #4a4a4a; }
.ln i.on { width: 14px; background: var(--c); }
/* مفتوح: الأقسام الثلاثة بأيقوناتها وألوانها، والحالي ممتلئ بلونه */
.seg { height: 60px; border-radius: 30px; display: flex; align-items: center; justify-content: center; gap: 8px; color: var(--c); font-weight: 700; font-size: 14px;
  transform: translateY(6px) scale(.9); opacity: 0; transition: transform .42s cubic-bezier(.2,.9,.2,1.15), opacity .3s; transition-delay: calc(var(--i) * 40ms); }
.dock.open .seg { transform: none; opacity: 1; }
.seg span { color: #e9e9e9; }
.seg.on { background: #2b2b2b; } .seg.on span { color: #fff; }
.seg:not(.on) span { color: #9a9a9a; }
/* لتحت: يصغر الشريط من الأعلى، وتختفي الأسماء بسلاسة، والأيقونات في أماكنها الأفقية نفسها (النقرة تصل للزر) */
.tab .lb { display: block; max-height: 18px; overflow: hidden; transition: opacity .25s ease, max-height .42s cubic-bezier(.2,.8,.2,1), transform .42s cubic-bezier(.2,.8,.2,1); }
.ln { transition: opacity .25s ease; }
.dock.min { height: 54px; bottom: 12px; border-radius: 27px; }
.dock.min .tab { height: 44px; gap: 0; border-radius: 22px; }
.dock.min .tab .lb { opacity: 0; max-height: 0; transform: translateY(4px); }
.dock.min .ln { opacity: 0; }
.dock.min .sw { gap: 0; }
.ph.scroll { overflow: hidden; } .ph.scroll .feed { position: absolute; inset: 0; overflow-y: auto; padding-bottom: 120px; scrollbar-width: none; }
@media (prefers-reduced-motion: reduce) { .nav, .segs, .seg, .dock, .tab, .tab .lb { transition: none; } }
'''

JS = '''
// حالة صنف بالاتجاه، كما في dock.js: لتحت 40px متصلة يصغر، لفوق 12px يرجع. الحركة نفسها انتقال CSS.
document.querySelectorAll('.ph.scroll').forEach((ph) => {
  const feed = ph.querySelector('.feed'), d = ph.querySelector('.dock');
  let last = 0, run = 0;
  feed.addEventListener('scroll', () => {
    const y = feed.scrollTop, dy = y - last; last = y;
    if (y < 24) { d.classList.remove('min'); run = 0; return; }
    run = dy > 0 ? Math.max(0, run) + dy : Math.min(0, run) + dy;
    if (run <= -12) d.classList.remove('min'); else if (run >= 40) d.classList.add('min');
  }, { passive: true });
});
document.querySelectorAll('.dock').forEach((d) => {
  d.addEventListener('click', (e) => {
    if (e.target.closest('[data-open]')) d.classList.add('open');
    const s = e.target.closest('[data-sec]');
    if (s) {
      const c = s.style.getPropertyValue('--c');
      d.querySelectorAll('.seg').forEach((x) => x.classList.toggle('on', x === s));
      const sw = d.querySelector('.sw'); sw.style.setProperty('--c', c);
      sw.querySelector('.sq').innerHTML = s.querySelector('svg').outerHTML.replace('width="28" height="28"', 'width="24" height="24"');
      const order = [...d.querySelectorAll('.seg')]; sw.querySelectorAll('.ln i').forEach((i, n) => i.classList.toggle('on', order[n] === s));
      setTimeout(() => d.classList.remove('open'), 160);
    }
    const t = e.target.closest('[data-tab]');
    if (t) d.querySelectorAll('.tab').forEach((x) => x.classList.toggle('on', x === t));
  });
});
'''

html = f'''<!DOCTYPE html>
<html lang="ar" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>VANTARA — شريط الجوال: نموذج 01</title><style>{CSS}</style></head><body><main>
<h1>شريط الجوال: نموذج 01</h1>
<p class="sub">السطح صلب بلا شفافية. أربعة فقط: الرئيسية، بحث، المكتبة، وصورة حسابك. وفي المنتصف مفتاح القسم: أيقونة القسم الحالي نفسها ملوّنة بلون القسم بلا أي إطار حولها، وتحتها ثلاثة خطوط تقول إن هناك ثلاثة أقسام، والخط الطويل الملوّن هو مكانك. اضغطه فيتحوّل الشريط كله إلى الأقسام الثلاثة بأيقوناتها وألوانها، اختر واحدًا فيرجع. الملف تفاعلي: افتحه واضغط. الألوان مثال: في التطبيق هي ما تختاره لكل قسم في المظهر.</p>
<h2>مغلق: القسم الحالي في المنتصف</h2>
<div class="row">{phone("أنمي، والرئيسية نشطة", cur="anime", active="home", pid="d1")}{phone("مانجا، والبحث نشط", cur="manga", active="search", pid="d2")}{phone("سينما، وحسابي نشط", cur="cinema", active="me", pid="d3")}</div>
<h2>مع التمرير: لتحت يصغر وتختفي الأسماء، لفوق يرجع</h2>
<div class="row">{phone("وسط الصفحة: كامل", cur="anime", active="home", pid="d6")}{phone("بعد التمرير لتحت: صغير بلا أسماء", cur="anime", active="home", pid="d7", small=True)}{phone("جرّبه: مرّر داخل الإطار", scroll=True, n=30, cur="manga", active="home", pid="d8")}</div>
<h2>مفتوح: اختر القسم</h2>
<div class="row">{phone("بعد الضغط على زر القسم", cur="anime", open_=True, pid="d4")}{phone("سينما هي الحالية", cur="cinema", open_=True, pid="d5")}</div>
</main><script>{JS}</script></body></html>'''
(HERE / 'index.html').write_text(html)
print('ok')
