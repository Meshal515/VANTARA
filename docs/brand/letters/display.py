"""خط «Vantara Display»: من شعار المالك (docs/brand/wordmark). كل حرف مستطيلات بسماكة الشعار، والزوايا تُدوَّر بقاعدته لا يدويًا:
العليا اليسرى ناعمة، والعليا اليمنى حادة، وأطراف القاعدة ناعمة. وميل الجيم والعين من V وA.

اعتمد المالك شكله في 31 ديسمبر 2026 («هذي ممتازه»). للعناوين الكبيرة وحدها، لا لمتن يُقرأ.
الموجود: الحروف العربية بأشكالها الأربعة. الناقص: الأرقام، والتشكيل، وعلامات الترقيم، واللاتيني.

pip install fonttools brotli shapely && python3 docs/brand/letters/display.py apps/web/fonts/VantaraDisplay.woff2
"""
import sys
from shapely.geometry import box, Polygon
from shapely.ops import unary_union
from fontTools.fontBuilder import FontBuilder
from fontTools.pens.t2CharStringPen import T2CharStringPen
from fontTools.feaLib.builder import addOpenTypeFeaturesFromString
S, BB, TH, AH, D, K = 40, 38, 107, 162, -66, 58
BIG, SHARP, IN, U = 35, 3, 9, 4
DOT, GAP = 39, 5
SB = 13
OV = 9  # الوصلتان تتداخلان فلا يظهر خط بين حرفين
def P(*pts): return Polygon(pts)
def R(*a): return box(min(a[0],a[2]), min(a[1],a[3]), max(a[0],a[2]), max(a[1],a[3]))
def clean(ring):
    p = [(round(x,3), round(y,3)) for x, y in ring.coords[:-1]]
    return [p[i] for i in range(len(p)) if abs((p[i][0]-p[i-1][0])*(p[(i+1)%len(p)][1]-p[i][1])-(p[i][1]-p[i-1][1])*(p[(i+1)%len(p)][0]-p[i][0])) > 1e-6]
def contour(ring, hole, left, right, small=False):
    p = clean(ring); n = len(p)
    if (Polygon(p).exterior.is_ccw) == hole: p.reverse()
    out, L = [], lambda a, b: ((a[0]-b[0])**2 + (a[1]-b[1])**2) ** .5
    rs = []
    for i in range(n):
        a, c, b = p[i-1], p[i], p[(i+1) % n]
        cross = (c[0]-a[0])*(b[1]-c[1]) - (c[1]-a[1])*(b[0]-c[0])
        la, lb = L(a, c), L(b, c)
        o = ((a[0]-c[0])/la+(b[0]-c[0])/lb, (a[1]-c[1])/la+(b[1]-c[1])/lb)  # إلى أين يميل الجسم من هذه الزاوية
        slant = min(abs(a[0]-c[0]), abs(a[1]-c[1])) > 2 or min(abs(b[0]-c[0]), abs(b[1]-c[1])) > 2
        lft, top = o[0] > 0, o[1] < 0
        joint = (left and c[0] <= 0 and c[1] in (0, BB)) or (right is not None and c[0] >= right and c[1] in (0, BB))
        if joint: r = 0
        elif hole: r = 5 if slant else 17 if (lft and top) else 7
        elif cross < 0: r = IN
        elif top: r = (8 if slant else BIG) if lft else SHARP
        elif slant: r = 18 if lft else 10
        elif lft: r = SHARP if min(la, lb) <= S + 1 and not (right is not None and max(a[0], b[0]) >= right) else BIG
        else: r = BIG
        if small and r > 4: r = min(r, 11)
        rs.append(r)
    for i in range(n):  # زاويتان على ضلع واحد لا تتجاوزانه
        j = (i+1) % n; e = L(p[i], p[j])
        if rs[i]+rs[j] > e: k = e/(rs[i]+rs[j]); rs[i] *= k; rs[j] *= k
    for i in range(n):
        a, c, b, r = p[i-1], p[i], p[(i+1) % n], rs[i]
        u = lambda q: ((q[0]-c[0])/L(q, c), (q[1]-c[1])/L(q, c))
        ua, ub = u(a), u(b)
        out.append(((c[0]+ua[0]*r, c[1]+ua[1]*r), (c[0]+ua[0]*r*.4, c[1]+ua[1]*r*.4), (c[0]+ub[0]*r*.4, c[1]+ub[1]*r*.4), (c[0]+ub[0]*r, c[1]+ub[1]*r), r))
    return out
def circle(cx, cy, d=DOT):
    r = d/2; k = r*.5523
    return [((cx+r, cy), [((cx+r, cy+k), (cx+k, cy+r), (cx, cy+r)), ((cx-k, cy+r), (cx-r, cy+k), (cx-r, cy)), ((cx-r, cy-k), (cx-k, cy-r), (cx, cy-r)), ((cx+k, cy-r), (cx+r, cy-k), (cx+r, cy))])]
G = {}
def glyph(name, rects, holes=(), adv=0, dots=(), left=False, right=False, small=()):
    G[name] = (rects, holes, adv, dots, left, right, small)
def nd(cx, y, n):
    o = (DOT+GAP)/2
    return [] if not n else [(cx, y)] if n == 1 else [(cx-o, y), (cx+o, y)] if n == 2 else [(cx-o, y), (cx+o, y), (cx, y+DOT-3)]
UP, DN = TH+10+DOT/2, -10-DOT/2
def ham(x, y, k=1.0):
    t = 19*k; return [R(x, y, x+t, y+52*k), R(x, y+52*k-t, x+44*k, y+52*k), R(x, y, x+52*k, y+t)]
# ── الأسنان ──
for n, (c, pos) in dict(beh=(1,'b'), teh=(2,'a'), theh=(3,'a'), noon=(1,'a'), yeh=(2,'b'), yehh=(0,'h')).items():
    dy = UP if pos != 'b' else DN; d = nd(K+S/2 if c != 2 else K+S/2-4, dy, c)
    h = ham(K-4, TH+8) if pos == 'h' else []
    glyph(n+'.init', [R(K,0,K+S,TH), R(0,0,K+S,BB)], adv=K+S, dots=d, left=True, small=h)
    glyph(n+'.medi', [R(K,0,K+S,TH), R(0,0,K+S,BB)], adv=K+S, dots=d, left=True, right=True, small=h)
for n, c, pos in (('beh',1,'b'), ('teh',2,'a'), ('theh',3,'a')):
    y = (TH-20+DOT/2 if c != 3 else TH-24+DOT/2) if pos == 'a' else DN
    glyph(n, [R(0,0,226,BB), R(0,0,S,76), R(226-S,0,226,TH)], adv=226, dots=nd(113-2, y, c))
    glyph(n+'.fina', [R(0,0,206,BB), R(0,0,S,76)], adv=206, dots=nd(118, y-18, c), right=True)
W = 172
glyph('noon', [R(0,D,W,D+BB), R(0,D,S,46), R(W-S,D,W,TH-20)], adv=W, dots=nd(W/2, 40, 1))
glyph('noon.fina', [R(0,D,W,D+BB), R(0,D,S,46), R(W-S,D,W,BB)], adv=W, dots=nd(W/2, 40, 1), right=True)
for n, c in (('yeh',2), ('alefm',0), ('yehh',0)):
    y = D-10-DOT/2
    glyph(n, [R(0,D,150,D+BB), R(0,D,S,40), R(110,D,150,TH-14), R(110,TH-52,204,TH-14)], adv=204, dots=nd(75, y, c), small=ham(56, 46) if n == 'yehh' else [])
    glyph(n+'.fina', [R(0,D,W,D+BB), R(0,D,S,40), R(W-S,D,W,BB)], adv=W, dots=nd(W/2, y, c), right=True, small=ham(60, 48) if n == 'yehh' else [])
# ── ا ل ──
glyph('alef', [R(0,0,S,AH)], adv=S); glyph('alef.fina', [R(0,0,S,AH)], adv=S, right=True)
glyph('alefh', [R(0,0,S,AH-24)], adv=S, small=ham(-6, AH-16)); glyph('alefh.fina', [R(0,0,S,AH-24)], adv=S, right=True, small=ham(-6, AH-16))
glyph('alefhb', [R(0,14,S,AH)], adv=S, small=ham(-6, -52)); glyph('alefhb.fina', [R(0,0,S,AH)], adv=S, right=True, small=ham(-6, -62))
glyph('alefmd', [R(0,0,S,AH-22)], adv=S, small=[R(-22,AH-8,62,AH+12)]); glyph('alefmd.fina', [R(0,0,S,AH-22)], adv=S, right=True, small=[R(-22,AH-8,62,AH+12)])
for f, r in (('init',False), ('medi',True)): glyph('lam.'+f, [R(K,0,K+S,AH), R(0,0,K+S,BB)], adv=K+S, left=True, right=r)
for f, r in (('',False), ('.fina',True)): glyph('lam'+f, [R(0,D,160,D+BB), R(0,D,S,46), R(120,D,160,AH)], adv=160, right=r)
# ── ك ──
for f, r in (('init',False), ('medi',True)): glyph('kaf.'+f, [R(K-8,69,K+32,AH), R(K-8,69,K+118,TH), R(K+78,0,K+118,TH), R(0,0,K+118,BB)], adv=K+118, left=True, right=r)
for f, r in (('',False), ('.fina',True)): glyph('kaf'+f, [R(0,0,200,BB), R(0,0,S,76), R(160,0,200,AH)], adv=200, right=r, small=ham(76, 62, 1.05))
# ── م ف ق و ه ة ──
def ring(x0, w, h=TH, y0=0): return R(x0, y0, x0+w, y0+h), R(x0+34, y0+BB-4, x0+w-37, y0+h-33)
for f, r in (('init',False), ('medi',True)):
    b, h = ring(K-14, 112, 100); glyph('meem.'+f, [b, R(0,0,K+90,BB)], [h], adv=K+98, left=True, right=r)
    for n, c in (('feh',1), ('qaf',2)): b, h = ring(K-8, 116); glyph(f'{n}.{f}', [b, R(0,0,K+100,BB)], [h], adv=K+108, dots=nd(K+52, UP, c), left=True, right=r)
    b = R(K-8,0,K+132,TH); glyph('heh.'+f, [b, R(0,0,K+132,BB)], [R(K+24,34,K+47,74), R(K+77,34,K+97,74)], adv=K+132, left=True, right=r)
for f, r in (('',False), ('.fina',True)):
    b, h = ring(0, 112, 100); glyph('meem'+f, [b, R(0,D-8,S,100)], [h], adv=112, right=r)
    b, h = ring(118, 118); glyph('feh'+f, [b, R(0,0,236,BB), R(0,0,S,76)], [h], adv=236, dots=nd(177, UP, 1), right=r)
    b, h = ring(66, 112); glyph('qaf'+f, [b, R(0,D-12,178,D-12+BB), R(0,D-12,S,40), R(138,D-12,178,TH)], [h], adv=178, dots=nd(122, UP, 2), right=r)
    b, h = ring(34, 114, 98, 9)
    for n, sm in (('waw',[]), ('wawh',ham(66, TH+9))): glyph(n+f, [b, R(108,-62,148,60), R(0,-62,148,-27)]+([R(108,0,160,BB)] if r else []), [h], adv=160 if r else 148, right=r, small=sm)
    for n, c in (('heh',0), ('tehm',2)): b, h = ring(0, 112); glyph(n+f, [b], [h], adv=112, dots=nd(56, UP, c), right=r)
# ── د ذ ر ز ──
for n, c in (('dal',0), ('thal',1)):
    H = [P((52,TH),(98,TH),(126,54),(126,0),(86,0),(86,50))]; glyph(n, H+[R(0,0,126,BB)], adv=126, dots=nd(80, UP, c)); glyph(n+'.fina', [P((54,TH),(100,TH),(144,BB),(98,BB)), R(0,0,152,BB)], adv=152, dots=nd(80, UP, c), right=True)
for n, c in (('reh',0), ('zain',1)):
    glyph(n, [R(56,-29,96,TH), R(0,-29,96,6)], adv=96, dots=nd(76, UP, c)); glyph(n+'.fina', [R(56,-29,96,74), R(0,-29,96,6), R(56,0,120,BB)], adv=120, dots=nd(76, 74+10+DOT/2, c), right=True)
# ── س ش ص ض ط ظ ──
T3 = 84
def teeth(x): return [R(x+i*62, 0, x+i*62+S-4, T3) for i in range(3)] + [R(x,0,x+160,BB)]
for n, c in (('seen',0), ('sheen',3)):
    for f, r in (('init',False), ('medi',True)): glyph(f'{n}.{f}', teeth(K-12)+[R(0,0,K+148,BB)], adv=K+148, dots=nd(K+68, T3+10+DOT/2, c), left=True, right=r)
    for f, r in (('',False), ('.fina',True)): glyph(n+f, teeth(124)+[R(0,D,160,D+BB), R(0,D,S,46), R(124,D,160,T3)], adv=284, dots=nd(204, T3+10+DOT/2, c), right=r)
for n, c in (('sad',0), ('dad',1)):
    for f, r in (('init',False), ('medi',True)): b, h = ring(K+40, 158, 96); glyph(f'{n}.{f}', [b, R(K-14,0,K+24,76), R(0,0,K+198,BB)], [h], adv=K+198, dots=nd(K+122, 98+10+DOT/2, c), left=True, right=r)
    for f, r in (('',False), ('.fina',True)): b, h = ring(172, 158, 96); glyph(n+f, [b, R(118,D,156,76), R(0,D,156,D+BB), R(0,D,S,46), R(118,0,330,BB)], [h], adv=330, dots=nd(254, 98+10+DOT/2, c), right=r)
for n, c in (('tah',0), ('zah',1)):
    for f, r, l in (('.init',False,True), ('.medi',True,True), ('',False,False), ('.fina',True,False)): x = K-10 if l else 0; b, h = ring(x, 176, 98); glyph(n+f, [b, R(x,0,x+S,AH)]+([R(0,0,x+50,BB)] if l else []), [h], adv=x+176, dots=nd(x+112, 98+10+DOT/2, c), left=l, right=r)
# ── ح ج خ ع غ ──
for n, (c, pos) in dict(hah=(0,'a'), jeem=(1,'b'), khah=(1,'a')).items():
    dy = UP if pos == 'a' else DN
    for f, r in (('init',False), ('medi',True)): glyph(f'{n}.{f}', [R(K-26,TH-BB,K+96,TH), R(K+56,0,K+96,TH), R(0,0,K+96,BB)], adv=K+96, dots=nd(K+30, dy, c), left=True, right=r)
    B = D-24
    C = [P((78,TH-4),(128,TH-4),(S+16,BB-16),(S,-16),(0,-16),(0,6)), R(0,B,S,6), R(0,B,190,B+BB)]
    glyph(n, C+[R(-8,TH-BB,172,TH)], adv=190, dots=nd(116 if pos == 'b' else 82, -5 if pos == 'b' else UP, c))
    B2 = B-8
    CF = [P((52,TH-4),(100,TH-4),(S+12,4),(S,-20),(0,-20),(0,2)), R(0,B2,S,2), R(0,B2,206,B2+BB)]
    glyph(n+'.fina', CF+[R(-8,TH-BB,150,TH), P((104,TH),(154,TH),(222,0),(172,0)), R(180,0,232,BB)], adv=232, dots=nd(118 if pos == 'b' else 72, -16 if pos == 'b' else UP, c), right=True)
for n, c in (('ain',0), ('ghain',1)):
    glyph(n+'.init', [R(K-14,0,K+26,TH), R(K-14,TH-BB,K+96,TH), R(0,0,K+108,BB)], adv=K+108, dots=nd(K+44, UP, c), left=True)
    glyph(n+'.medi', [P((K-32,114),(K+116,114),(K+66,8),(K+18,8)), R(0,0,K+116,BB)], [P((K+18,80),(K+66,80),(K+50,BB+6),(K+34,BB+6))], adv=K+116, dots=nd(K+42, 110+10+DOT/2, c), left=True, right=True)
    glyph(n, [R(14,30,14+S,TH+8), R(14,TH+8-BB,140,TH+8), R(14,10,150,10+BB), P((14,46),(66,46),(S,2),(S,-8),(0,-8),(0,8)), R(0,D-24,S,8), R(0,D-24,184,D-24+BB)], adv=184, dots=nd(70, TH+14+DOT/2, c))
    glyph(n+'.fina', [P((6,114),(154,114),(104,8),(56,8)), R(0,0,178,BB), R(0,D-24,S,BB), R(0,D-24,178,D-24+BB)], [P((56,80),(104,80),(88,BB+6),(72,BB+6))], adv=178, dots=nd(80, 110+10+DOT/2, c), right=True)
glyph('hamza', [], adv=92, small=ham(2, 0, 1.75))
CH = dict(alef='ا', alefh='أ', alefhb='إ', alefmd='آ', beh='ب', teh='ت', theh='ث', jeem='ج', hah='ح', khah='خ', dal='د', thal='ذ', reh='ر', zain='ز', seen='س', sheen='ش', sad='ص', dad='ض', tah='ط', zah='ظ', ain='ع', ghain='غ', feh='ف', qaf='ق', kaf='ك', lam='ل', meem='م', noon='ن', heh='ه', tehm='ة', waw='و', wawh='ؤ', yeh='ي', alefm='ى', yehh='ئ', hamza='ء')
def draw(name):
    rects, holes, adv, dots, left, right, small = G[name]
    rects = rects + ([R(-OV,0,8,BB)] if left and rects else []) + ([R(adv-8,0,adv+OV,BB)] if right and rects else [])
    ox = 0 if left else SB; total = adv + ox + (0 if right else SB); pen = T2CharStringPen(total*U, None); q = lambda p: (round((p[0]+ox)*U), round(p[1]*U))
    def emit(cs):
        first = True
        for a, c1, c2, b, r in cs:
            (pen.moveTo if first else pen.lineTo)(q(a)); first = False
            if r > .5: pen.curveTo(q(c1), q(c2), q(b))
        pen.closePath()
    for group, sm in ((rects, False), (small, True)):
        if not group: continue
        g = unary_union(group)
        if not sm and holes: g = g.difference(unary_union(holes))
        for poly in (g.geoms if hasattr(g, 'geoms') else [g]):
            emit(contour(poly.exterior, False, left, adv if right else None, sm))
            for h in poly.interiors: emit(contour(h, True, False, None, sm))
    for d in dots:
        for start, segs in circle(*d):
            pen.moveTo(q(start)); [pen.curveTo(*map(q, s)) for s in segs]; pen.closePath()
    return pen.getCharString(), total*U
names = ['.notdef', 'space'] + sorted(G); cs, hm = {}, {}
for n in names:
    if n in G: cs[n], hm[n] = draw(n); hm[n] = (hm[n], 0)
    else: p = T2CharStringPen(60*U, None); cs[n], hm[n] = p.getCharString(), (60*U, 0)
fb = FontBuilder(1000, isTTF=False); fb.setupGlyphOrder(names); fb.setupCharacterMap({32: 'space', **{ord(v): k for k, v in CH.items()}})
fb.setupCFF('VantaraDisplay', {'FullName': 'Vantara Display'}, cs, {}); fb.setupHorizontalMetrics(hm); fb.setupHorizontalHeader(ascent=900, descent=-480)
fb.setupNameTable({'familyName': 'Vantara Display', 'styleName': 'Regular'}); fb.setupOS2(sTypoAscender=900, sTypoDescender=-480, usWinAscent=900, usWinDescent=480); fb.setupPost()
fea = 'languagesystem DFLT dflt;\nlanguagesystem arab dflt;\n' + ''.join('feature %s {\n%s} %s;\n' % (f, ''.join(f'  sub {n} by {n}.{f};\n' for n in CH if f'{n}.{f}' in G), f) for f in ('init', 'medi', 'fina'))
TAIL = [n for n in G if n.split('.')[0] in ('reh', 'zain', 'waw', 'wawh')]
LOW = ('beh', 'yeh', 'jeem', 'alefhb')
flat = lambda n: n in G and '.medi' not in n and '.fina' not in n and n.split('.')[0] not in LOW and min([q[1] for rc in G[n][0] for q in rc.exterior.coords] or [0]) >= 0
A, Bk = [n for n in G if flat(n)], [n for n in G if n == 'beh.init'] + [n for n in ('reh', 'zain', 'waw', 'wawh', 'beh')]
fea += 'feature kern {\n lookupflag RightToLeft;\n pos [%s] [%s] <%d 0 %d 0>;\n pos [%s] [%s] <%d 0 %d 0>;\n} kern;\n' % (' '.join(TAIL), ' '.join(A), -26*U, -26*U, ' '.join(TAIL), ' '.join(Bk), -10*U, -10*U)
addOpenTypeFeaturesFromString(fb.font, fea); fb.font.flavor = 'woff2' if sys.argv[1].endswith('.woff2') else None; fb.save(sys.argv[1]); print(len(G), 'شكل')
