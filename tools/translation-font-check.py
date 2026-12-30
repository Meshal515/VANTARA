#!/usr/bin/env python3
"""بصمات وجوه الترجمة ورخصها وحروفها العربية في نسختيها (أندرويد والويب)؛ الرسم على الجهاز يثبته LetteringDeviceTest."""
import hashlib, json, pathlib
from fontTools.ttLib import TTFont
repo = pathlib.Path(__file__).resolve().parents[1]
root = repo / 'android/app/src/main/assets'
manifest = json.loads((root / 'fonts/translation-v2/manifest.json').read_text())
sha = lambda p: hashlib.sha256(p.read_bytes()).hexdigest()
required = 'ابتثجحخدذرزسشصضطظعغفقكلمنهويءآأؤإئاةى،؟٠١٢٣٤٥٦٧٨٩'
used = {face for pack in manifest['packs'].values() for key, face in pack.items() if key not in ('name', 'hint', 'note')}
used |= {manifest['faces'][f]['bold'] for f in used if 'bold' in manifest['faces'][f]}
assert used <= set(manifest['faces']), used - set(manifest['faces'])
assert set(manifest['faces']) == used, ('وجه لا تستعمله حزمة', set(manifest['faces']) - used)
web_notice = (repo / 'apps/web/fonts/lettering/OFL.txt').read_text()
for face, entry in manifest['faces'].items():
    assert sha(root / entry['asset']) == entry['sha256'], face
    assert sha(repo / 'apps/web' / entry['web']) == entry['webSha256'], face
    notice = root / entry['license']
    assert sha(notice) == entry['licenseSha256'] and 'SIL OPEN FONT LICENSE Version 1.1' in notice.read_text(), face
    assert f"===== {entry['from']} (" in web_notice, face
    assert manifest['faces'][entry.get('bold', face)]['from'] == entry['from'], (face, 'الأثقل من عائلة أخرى')
    shapes = []
    for path in (root / entry['asset'], repo / 'apps/web' / entry['web']):
        with TTFont(path) as font:
            cmap = font.getBestCmap()
            missing = [c for c in required if ord(c) not in cmap]
            assert not missing, (face, missing)
            assert 'GSUB' in font and 'fvar' not in font, face
            if 'glyf' in font and 0x2026 in cmap:
                wide = lambda c: font['glyf'][cmap[c]].xMax - font['glyf'][cmap[c]].xMin
                assert wide(0x2026) > 2.2 * wide(0x2E), (face, 'علامة الحذف ليست ثلاث نقاط')
            shapes.append((len(font.getGlyphOrder()), [font['hmtx'][g] for g in font.getGlyphOrder()]))
    assert shapes[0] == shapes[1], (face, 'نسخة الويب غير نسخة أندرويد')
print(len(manifest['faces']), 'وجهًا: البصمات والرخص والحروف العربية وتطابق النسختين سليمة؛ الرسم على الجهاز لم يُثبت هنا')
