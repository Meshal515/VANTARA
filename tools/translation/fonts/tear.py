"""خطوط الذروة: تمزّق حروف خط عربي مفتوح الرخصة كما تمزّقها فرشاة جافة، أو تُسيل منها قطرات.

المالك، 31 ديسمبر 2026: «هذه نوع الخطوط اللي أبيها… كلها لها معنى». لا خط عربي مفتوح بهذه الروح، فيُصنع من خط سميك: حافة
تتموّج قليلًا، وخدوش شعر جافة، وخيوط حادة من أطراف الضربات بميل واحد، ورذاذ قليل. عند موضع الوصل بين حرفين يعود الشكل إلى أصله
فتلتقي الحروف بلا ثغرة، وعرض الحرف لا يتغير فلا يتغير التنضيد. الأعداد من اسم الحرف والبذرة: البناء نفسه يعطي البايتات نفسها.
"""
import math, random
import numpy as np
from fontTools.pens.recordingPen import DecomposingRecordingPen
from fontTools.pens.ttGlyphPen import TTGlyphPen


def flat(font, name, step):
    gs = font.getGlyphSet(); pen = DecomposingRecordingPen(gs); gs[name].draw(pen); out = []; cur = []
    def seg(p0, f):
        n = max(1, int(math.ceil(max(4, sum(math.dist(f(i/8), f((i+1)/8)) for i in range(8))) / step)))
        cur.extend(f((i+1)/n) for i in range(n))
    for op, a in pen.value:
        if op == 'moveTo': cur = [a[0]]
        elif op == 'lineTo': p0, p1 = cur[-1], a[0]; seg(p0, lambda t: (p0[0]+(p1[0]-p0[0])*t, p0[1]+(p1[1]-p0[1])*t))
        elif op == 'qCurveTo':
            pts = list(a)
            if pts[-1] is None: # كلها نقط تحكم
                pts = pts[:-1]; s = ((pts[-1][0]+pts[0][0])/2, (pts[-1][1]+pts[0][1])/2); cur = [s]; pts.append(s)
            ctr = pts[:-1]; end = pts[-1]
            for i, c in enumerate(ctr):
                e = end if i == len(ctr)-1 else ((c[0]+ctr[i+1][0])/2, (c[1]+ctr[i+1][1])/2); p0 = cur[-1]
                seg(p0, lambda t, p0=p0, c=c, e=e: ((1-t)**2*p0[0]+2*t*(1-t)*c[0]+t*t*e[0], (1-t)**2*p0[1]+2*t*(1-t)*c[1]+t*t*e[1]))
        elif op in ('closePath', 'endPath'):
            if len(cur) > 1 and math.dist(cur[0], cur[-1]) < 1: cur.pop()
            elif len(cur) > 1:
                p0, p1 = cur[-1], cur[0]; seg(p0, lambda t: (p0[0]+(p1[0]-p0[0])*t, p0[1]+(p1[1]-p0[1])*t)); cur.pop()
            if len(cur) > 2: out.append(cur)
    return out
area = lambda c: sum(c[i-1][0]*c[i][1]-c[i][0]*c[i-1][1] for i in range(len(c)))/2

def rdp(p, tol):
    if len(p) < 3: return p
    a = np.array(p[0]); b = np.array(p[-1]); d = b-a; L = np.hypot(*d); q = np.array(p[1:-1])
    dist = np.abs(d[0]*(q[:,1]-a[1])-d[1]*(q[:,0]-a[0]))/L if L > 1e-6 else np.hypot(q[:,0]-a[0], q[:,1]-a[1])
    k = int(dist.argmax())
    return rdp(p[:k+2], tol)[:-1]+rdp(p[k+1:], tol) if dist[k] > tol else [p[0], p[-1]]
def simple(c, tol):
    h = len(c)//2; return rdp(c[:h+1], tol)[:-1]+rdp(c[h:]+[c[0]], tol)[:-1]

def tear(f, wave=5.5, spike=170, ends=.8, along=.03, lean=.20, nick=.05, bleed=0, seed=7):
    glyf = f['glyf']; hmtx = f['hmtx']; u = f['head'].unitsPerEm/1000; new = {}
    for g in f.getGlyphOrder():
        cs = flat(f, g, 12*u)
        if not cs: continue
        adv = hmtx[g][0]; r = random.Random(f'{seed}/{g}'); pen = TTGlyphPen(None); xs = [p[0] for c in cs for p in c]
        sign = 1 if sum(area(c) for c in cs) > 0 else -1
        left = min(xs) <= 12*u; right = max(xs) >= adv-12*u
        def calm(x, y):
            # الوصل: عند الحافتين يعود الشكل إلى أصله فتلتقي الحروف بلا ثغرة
            if adv <= 0 or y > 330*u: return 1
            d = min(x if left else 1e9, adv-x if right else 1e9)
            return max(0, min(1, (d-26*u)/(70*u)))
        extra = []; fallen = []
        def streak(x, y, up, size, w):
            ln = size*u; s = 1 if up else -1; y0 = y-s*20*u; dx = lean*ln*s; tip = (x+dx+r.gauss(0, 3)*u, y0+s*(ln+20*u)); bend = r.gauss(0, 2.5)*u; w *= u
            extra.append([(x-w, y0), (x-w*.34+dx*.5+bend, y0+s*ln*.5), tip, (x+w*.4+dx*.5+bend, y0+s*ln*.48), (x+w, y0)])
            if r.random() < .3:
                for _ in range(r.randint(1, 2)):
                    q = r.uniform(3.5, 7)*u; cx = tip[0]+r.gauss(0, 14)*u; cy = tip[1]+s*r.uniform(-20, 26)*u
                    extra.append([(cx+q*math.cos(t)*r.uniform(.6, 1.2), cy+q*math.sin(t)*r.uniform(.7, 1.6)) for t in (0, 1.9, 4)])
        def drop(x, y, size, w):
            # خيط دم: يضيق ثم ينتهي بقطرة مستديرة
            ln = size*u; w *= u; q = w*r.uniform(1.15, 1.5); y1 = y-ln; y0 = y+26*u
            ring = [(x+q*math.sin(t), y1-q*.35-q*1.15*math.cos(t)) for t in (-2.3, -1.75, -1.2, -.6, 0, .6, 1.2, 1.75, 2.3)]
            extra.append([(x-w*1.7, y0), (x-w*.95, y-14*u), (x-w*.62, y-ln*.55)]+ring+[(x+w*.62, y-ln*.55), (x+w*.95, y-14*u), (x+w*1.7, y0)])
        for c in cs:
            n = len(c); solid = area(c)*sign > 0; small = abs(area(c)) < 9000*u*u; out = []; ph = [r.random()*6.28 for _ in range(3)]; last = -99; marked = 0
            per = n*12.0
            for i, (x, y) in enumerate(c):
                a, b = c[i-3], c[(i+3) % n]; ux, uy = x-a[0], y-a[1]; vx, vy = b[0]-x, b[1]-y; tx, ty = b[0]-a[0], b[1]-a[1]; L = math.hypot(tx, ty) or 1; nx, ny = ty/L*sign, -tx/L*sign
                turn = math.degrees(math.atan2(ux*vy-uy*vx, ux*vx+uy*vy))*sign; k = calm(x, y); t = i/n*per
                d = (math.sin(t/38+ph[0])*.55+math.sin(t/17+ph[1])*.3+math.sin(t/71+ph[2])*.6)*wave*u*k*(.6 if small else 1)
                if r.random() < nick: d -= r.uniform(4, 13)*u*k*(.5 if small else 1)  # خدش شعرة جافة
                out.append((x+nx*d, y+ny*d))
                if not solid or k < .8 or i-last < 2: continue
                if bleed:
                    # الدم يسيل من أسفل الضربة وحده، والفراغ بين خيطين لا يقل عن عرضهما
                    if ny < -.8 and all(abs(x-o) > 62*u for o in fallen) and r.random() < bleed: last = i; fallen.append(x); drop(x, y, spike*(.35 if small else 1)*min(1.8, .25+r.expovariate(1.6)), r.uniform(9, 17)*(.6 if small else 1))
                    continue
                corner = turn > 28 and abs(ny) > .25; flatedge = abs(ny) > .72
                # النقط تُقرأ قبل أن تُمزَّق: خيط واحد قصير على الأكثر
                if small and marked > 0: continue
                if corner and r.random() < ends*(.4 if small else 1) or flatedge and r.random() < along:
                    up = ny > 0; last = i; marked += small; base = spike*(.34 if small else 1)*(.62 if up else 1)
                    for m in range(1 if small else (r.choice([1, 2, 2, 3]) if corner else 1)):
                        streak(x+r.gauss(0, 13)*u*(m > 0), y, up, base*min(1.7, .25+r.expovariate(2.2)), r.uniform(8, 17)*(.6 if small else 1))
            for q in (simple(out, (1.6 if small else 3.2)*u),):
                pts = [(round(p), round(z)) for p, z in q]
                if len(pts) > 2: pen.moveTo(pts[0]); [pen.lineTo(p) for p in pts[1:]]; pen.closePath()
        for s in extra:
            if (area(s) > 0) != (sign > 0): s = s[::-1]
            pts = [(round(a), round(b)) for a, b in s]; pen.moveTo(pts[0]); [pen.lineTo(p) for p in pts[1:]]; pen.closePath()
        new[g] = pen.glyph()
    for g, gl in new.items(): glyf[g] = gl; gl.recalcBounds(glyf); hmtx[g] = (hmtx[g][0], gl.xMin)
