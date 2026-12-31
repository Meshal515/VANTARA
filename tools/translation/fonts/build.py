#!/usr/bin/env python3
"""حزم خطوط الترجمة: من مصادر OFL مثبّتة ببصمتها إلى وجوه ثابتة الوزن ومقصوصة على العربية.

لكل وجه ملفان بالحروف نفسها: TTF لأندرويد (Typeface لا يفتح WOFF2) وWOFF2 لطبقة الويب. والقياسات التي يحتاجها
التنضيد (طول الألف، نزول الياء، معامل الحجم البصري) تُقاس من الحروف هنا، فلا يقيسها الجهاز ولا تختلف بين المحركين.
الاسم الداخلي يتغير (VT …) لأن المقصوص نسخة معدّلة، والرخصة وحقوق الأصل باقيتان مع كل ملف.

  build.py <مجلد التنزيل>      يحتاج fonttools وbrotli وuharfbuzz
"""
import hashlib, io, json, math, os, sys, urllib.parse, urllib.request
from fontTools import subset
from fontTools.ttLib import TTFont
from fontTools.pens.ttGlyphPen import TTGlyphPen
from fontTools.varLib import instancer
import uharfbuzz as hb
from tear import tear

HERE = os.path.dirname(os.path.abspath(__file__)); REPO = os.path.abspath(os.path.join(HERE, '../../..'))
ASSETS = os.path.join(REPO, 'android/app/src/main/assets/fonts/translation-v2'); WEB = os.path.join(REPO, 'apps/web/fonts/lettering')
CONFIG = json.load(open(os.path.join(HERE, 'packs.json'), encoding='utf-8'))
UNICODES = [*range(0x20, 0x7F), 0xA0, 0xAB, 0xBB, 0xB7, 0xD7, 0x60C, 0x61B, 0x61F, *range(0x621, 0x63B), *range(0x640, 0x656), *range(0x660, 0x66D), 0x670, 0x671,
            0x67E, 0x686, 0x698, 0x6A4, 0x6A9, 0x6AF, 0x6CC, 0x200C, 0x200D, 0x200E, 0x200F, 0x2013, 0x2014, 0x2018, 0x2019, 0x201C, 0x201D, 0x2022, 0x2026]
# خطوط الذروة: كلمة أو جملة قصيرة عربية بعلاماتها وأرقامها، بلا لاتينية
LOUD = [u for u in UNICODES if u >= 0x600 or u in (0x20, 0xA0, 0x21, 0x22, 0x28, 0x29, 0x2D, 0x2E, 0x3A, 0xAB, 0xBB, *range(0x30, 0x3A))]
FEATURES = ['init', 'medi', 'fina', 'isol', 'rlig', 'liga', 'calt', 'ccmp', 'locl', 'mark', 'mkmk', 'kern', 'curs', 'rclt', 'med2', 'fin2', 'fin3']

def sha(b): return hashlib.sha256(b).hexdigest()

def fetch(cache, src):
    path = os.path.join(cache, sha(src['url'].encode())[:16])
    if not os.path.exists(path):
        with urllib.request.urlopen(urllib.parse.quote(src['url'], safe=':/%')) as r: open(path, 'wb').write(r.read())
    data = open(path, 'rb').read()
    if sha(data) != src['sha256']: raise SystemExit(f"بصمة مختلفة: {src['url']}\n  {sha(data)}")
    return data

def dots(font):
    """علامة الحذف في Lalezar نقطة واحدة: «آه…» تُقرأ «آه.». تُركّب من نقطها الثلاث."""
    cmap = font.getBestCmap()
    if 0x2026 not in cmap or 'glyf' not in font: return
    glyf = font['glyf']; one = cmap[0x2E]; three = cmap[0x2026]; box = lambda n: (glyf[n].recalcBounds(glyf) or glyf[n]); a = box(one); b = box(three)
    if b.xMax - b.xMin > 2.2 * (a.xMax - a.xMin): return
    pen = TTGlyphPen(font.getGlyphSet()); step = round((a.xMax - a.xMin) * 1.28)
    for k in range(3): pen.addComponent(one, (1, 0, 0, 1, k * step, 0))
    glyf[three] = pen.glyph(); font['hmtx'][three] = (font['hmtx'][one][0] + 2 * step, font['hmtx'][one][1])

def make(face, spec, cache):
    font = TTFont(io.BytesIO(fetch(cache, CONFIG['sources'][spec['source']])))
    if 'fvar' in font:
        axes = {a.axisTag: a.defaultValue for a in font['fvar'].axes}; axes.update(spec.get('axes', {})); font = instancer.instantiateVariableFont(font, axes)
    dots(font)
    o = subset.Options(); o.layout_features = [f for f in FEATURES if f not in spec.get('drop', [])]; o.hinting = False; o.name_IDs = [0, 1, 2, 3, 4, 5, 6, 13, 14]; o.notdef_outline = True; o.glyph_names = False; o.drop_tables += ['DSIG', 'STAT', 'MVAR', 'HVAR', 'avar', 'COLR', 'CPAL', 'meta', 'gasp', 'BASE', 'vmtx', 'vhea', 'VORG']
    s = subset.Subsetter(o); s.populate(unicodes=LOUD if 'tear' in spec else [u for u in UNICODES if u >= 0x600 or u in (0x20, 0xA0, 0x2E)] if spec.get('arabicOnly') else UNICODES); s.subset(font)
    if 'tear' in spec: tear(font, **spec['tear'])
    label = f"VT {face}"
    for rec in list(font['name'].names):
        if rec.nameID in (1, 4): rec.string = label
        elif rec.nameID == 2: rec.string = 'Regular'
        elif rec.nameID in (3, 6): rec.string = 'VT-' + face
    font['OS/2'].usWeightClass = 400
    font['head'].modified = font['head'].created  # البناء نفسه يعطي البايتات نفسها
    font.recalcTimestamp = False
    buf = io.BytesIO(); font.save(buf); ttf = buf.getvalue()
    web = TTFont(io.BytesIO(ttf), recalcTimestamp=False); web.flavor = 'woff2'; buf = io.BytesIO(); web.save(buf)
    return ttf, buf.getvalue()

def measure(ttf):
    face = hb.Face(ttf); font = hb.Font(face); upm = face.upem
    def shape(t):
        b = hb.Buffer(); b.add_str(t); b.guess_segment_properties(); hb.shape(font, b, {}); x = 0; top = -1e9; low = 1e9
        for i, p in zip(b.glyph_infos, b.glyph_positions):
            e = font.get_glyph_extents(i.codepoint)
            if e and e.height: top = max(top, p.y_offset + e.y_bearing); low = min(low, p.y_offset + e.y_bearing + e.height)
            x += p.x_advance
        return x / upm, top / upm, low / upm
    alef = shape('ا')[1]; seen = shape('سه')[1]; tail = -min(shape('ي')[2], shape('ر')[2], shape('ن')[2]); deep = -min(shape('ج')[2], shape('ع')[2]); hat = shape('أ')[1]
    # حجم بصري واحد: خطان بالمقاس نفسه يُريان بالمقاس نفسه، مهما اختلف رسمهما داخل المربع
    scale = 0.62 / math.sqrt(alef * seen * 1.35)
    r = lambda v: round(v, 4)
    said = 'لا أستطيع أن أشكرك بما يكفي، لكن إن كان هذا سيؤلمه من جديد فلا تقتربي منه بعد اليوم.'
    return {'avg': r(shape(said)[0] / len(said)), 'scale': r(scale), 'asc': r(alef), 'desc': r(tail), 'lead': r(max(hat + deep, alef + tail + 0.18) * 1.02), 'tatweel': r(shape('ـ')[0]) if shape('سـه')[0] > shape('سه')[0] + 0.02 else 0}

def main(cache):
    os.makedirs(cache, exist_ok=True); os.makedirs(WEB, exist_ok=True)
    for d in (ASSETS, WEB):
        for f in os.listdir(d): os.remove(os.path.join(d, f))
    faces = {}; licences = {}
    for face, spec in CONFIG['faces'].items():
        ttf, woff = make(face, spec, cache); src = CONFIG['sources'][spec['source']]; lic = fetch(cache, src['licence']); name = spec['source'] + '.OFL.txt'
        open(os.path.join(ASSETS, face + '.ttf'), 'wb').write(ttf); open(os.path.join(WEB, face + '.woff2'), 'wb').write(woff); open(os.path.join(ASSETS, name), 'wb').write(lic); licences[spec['source']] = lic
        # التمزيق لا يغيّر حجم الحرف البصري: القياس من الحرف قبله، والنزول من بعده فلا تلمس خيوطه السطر التالي
        m = measure(make(face, {k: v for k, v in spec.items() if k != 'tear'}, cache)[0]) if 'tear' in spec else measure(ttf); m['tatweel'] = 0 if spec.get('kashida') is False else m['tatweel']; m['gap'] = spec.get('gap', 1)  # الرقعة تتقارب كلماتها
        if 'bold' in spec: m['bold'] = spec['bold']; assert CONFIG['sources'][CONFIG['faces'][spec['bold']]['source']]['family'] == src['family'], face  # الأثقل من العائلة نفسها
        if 'cut' in spec: m['cut'] = spec['cut']
        faces[face] = {'asset': f'fonts/translation-v2/{face}.ttf', 'sha256': sha(ttf), 'web': f'fonts/lettering/{face}.woff2', 'webSha256': sha(woff), 'from': src['family'], 'axes': spec.get('axes', {}), **{k: spec[k] for k in ('note',) if spec.get(k)}, 'source': src['url'], 'sourceSha256': src['sha256'], 'license': 'fonts/translation-v2/' + name, 'licenseSha256': sha(lic), **m}
        print(f"{face:16} ttf {len(ttf)//1024:4}KB woff2 {len(woff)//1024:3}KB", m)
    # رخصة الويب ملف واحد: OFL يطلب أن ترافق الخطوطَ حيث وُزعت
    open(os.path.join(WEB, 'OFL.txt'), 'w', encoding='utf-8').write('\n\n'.join(f"===== {CONFIG['sources'][k]['family']} (modified: subset, static, renamed VT) =====\n{v.decode('utf-8', 'replace').lstrip(chr(0xFEFF)).strip()}" for k, v in licences.items()) + '\n')
    manifest = {'schema': 2, 'faces': faces, 'packs': CONFIG['packs'], 'genres': CONFIG['genres'], 'calm': CONFIG['calm'], 'fallback': CONFIG['fallback']}
    open(os.path.join(ASSETS, 'manifest.json'), 'w', encoding='utf-8').write(json.dumps(manifest, ensure_ascii=False, indent=1) + '\n')
    slim = {k: {f: v[f] for f in ('scale', 'asc', 'desc', 'lead', 'tatweel', 'gap', 'avg', 'bold', 'cut') if f in v} for k, v in faces.items()}
    open(os.path.join(REPO, 'apps/web/lib/lettering-packs.js'), 'w', encoding='utf-8').write('/** مولَّد من tools/translation/fonts/packs.json بأداة build.py: لا يُحرَّر باليد. النسخة نفسها في manifest.json لأندرويد. */\n'
        + ''.join(f'export const {n} = {json.dumps(v, ensure_ascii=False)};\n' for n, v in (('FACES', slim), ('PACKS', CONFIG['packs']), ('GENRES', CONFIG['genres']), ('CALM', CONFIG['calm']), ('FALLBACK', CONFIG['fallback'])))
        + '/** خطوط الحوار للمترجم: يختار منها للعمل، والمعرّف هو معرّف الحزمة. */\nexport const DIALOGUE_FACES = Object.entries(PACKS).map(([id, p]) => ({ id, note: p.note }));\n')
    total = lambda d, e: sum(os.path.getsize(os.path.join(d, f)) for f in os.listdir(d) if f.endswith(e)) // 1024
    print('المجموع: ttf', total(ASSETS, '.ttf'), 'KB، woff2', total(WEB, '.woff2'), 'KB')

if __name__ == '__main__': main(sys.argv[1])
