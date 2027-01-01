#!/usr/bin/env python3
"""
يشاهد تسجيل شاشة ويكتب ما حدث فيه بالثواني: متى لمس الإصبع، ومتى ردّ التطبيق، وأين وقف، وأين تعتم الشاشة، وما ظهر وحده.

    python3 tools/ui-qa/watch-video.py مقطع.mp4 [مجلد الناتج] [--story 24]

المشاهدة إطارًا إطارًا بالعين تفوّت ما لا يُرى في صورة: الوقت. وهنا يُقاس من الفيديو نفسه:
  • الإصبع: دائرة «إظهار اللمسات» في أندرويد. يلزم تشغيلها في التسجيل، وبلاها تبقى بقية القياسات.
  • «وقفة»: الإصبع يتحرك والصفحة ثابتة، أو ضغطة لم يتغير بعدها شيء، أو الضغطة نفسها تُعاد والشاشة مكانها. لا تفسير لها غير تطبيق لا يرد.
  • «تقطيع»: حركة جارية توقفت ثم قفزت. يُقارن بإيقاع التسجيل نفسه، فمقطع 30 إطارًا لا يُتهم بما ليس فيه.
  • «سواد»: الإضاءة تهبط وتعود.
  • «ظهر وحده»: تغيّر بلا لمسة قبله.
الناتج: story.jpg (لوحة القصة بالأزمنة) وreport.json والملخص على الشاشة. لا يُرفع شيء من المقطع إلى أي مكان.
حدوده: لا يفهم الكلام ولا يعرف اسم الشاشة، ولا يرى ما بين إطارين. يقول أين ومتى وكم، والسبب من الكود.
"""
import json, os, subprocess, sys
import cv2
import numpy as np

W = 360  # عرض العمل: نصف تسجيل الجوال


def probe(path):
    out = subprocess.run(['ffprobe', '-v', 'error', '-select_streams', 'v', '-show_entries', 'frame=pts_time', '-of', 'csv=p=0', path], capture_output=True, text=True).stdout
    return np.array([float(x.strip(',')) for x in out.split() if x.strip(',')])


def frames(path):
    """كل إطار مرتين: بعرض 720 للتحقق من الإصبع، وبنصفه للقياس."""
    cap = cv2.VideoCapture(path)
    while True:
        ok, f = cap.read()
        if not ok:
            break
        h, w = f.shape[:2]
        big = f if w == W * 2 else cv2.resize(f, (W * 2, int(round(h * W * 2 / w))), interpolation=cv2.INTER_AREA)
        yield big, cv2.resize(big, (W, big.shape[0] // 2), interpolation=cv2.INTER_AREA)
    cap.release()


ANGLES = np.linspace(0, 2 * np.pi, 20, endpoint=False)
DISK = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (11, 11)).astype(np.float32)
DISK /= DISK.sum()


def finger(big, x, y, loose=False):
    """
    نقطة «إظهار اللمسات» وحدها: قرص رمادي متجانس نصف قطره 17 (بعرض 720)، وحلقة رقيقة أزرق من وسطه، وما خارجها مختلف من كل جهة تقريبًا.
    الحروف ونقاط الواجهة تشبه القرص ولا حلقة لها. يعيد الدرجة والمركز.
    """
    h, w = big.shape[:2]
    best = (0, x, y)
    for dy in (-3, -1, 1, 3):
        for dx in (-3, -1, 1, 3):
            cx, cy = x + dx, y + dy
            if cx < 24 or cy < 46 or cx > w - 25 or cy > h - 25:
                continue
            core = big[cy - 7:cy + 8, cx - 7:cx + 8].reshape(-1, 3).astype(np.float32)
            mid, flat = core.mean(0), core.std(0).max()
            # شبه شفاف: يأخذ من لون ما تحته، ويبقى رماديًا. والثابت فوق كل خلفية هو حلقته
            if flat > 9 or not 120 < mid.mean() < 246 or mid.max() - mid.min() > 52:
                continue
            at = lambda r: big[np.clip((cy + r * np.sin(ANGLES)).round().astype(int), 0, h - 1), np.clip((cx + r * np.cos(ANGLES)).round().astype(int), 0, w - 1)].astype(np.float32)
            ring, out = np.maximum(at(14)[:, 0] - at(14)[:, 2], at(15)[:, 0] - at(15)[:, 2]) - (mid[0] - mid[2]), np.abs(at(21).mean(1) - mid.mean())
            rim = np.maximum(at(14).mean(1), at(15).mean(1)) - mid.mean()
            blue, apart, lit = (ring > 5).mean(), (out > 12).mean(), (rim > 3).mean()
            score = blue * apart * lit
            fine = (blue > 0.6 and apart > 0.6 and lit > 0.5 and np.median(ring) > 7 and np.median(rim) > 2) if loose else (blue > 0.8 and apart > 0.8 and lit > 0.7 and np.median(ring) > 11 and np.median(rim) > 6)
            if fine and score > best[0]:
                best = (score, cx, cy)
    return best


def dots(big, bgr, loose=False):
    """أين يمكن أن يكون الإصبع، ثم التحقق من كل موضع بشكله ولونه."""
    g = cv2.cvtColor(bgr, cv2.COLOR_BGR2GRAY).astype(np.float32)
    m = cv2.filter2D(g, -1, DISK)
    v = cv2.filter2D(g * g, -1, DISK) - m * m
    sat = cv2.blur(bgr.max(2).astype(np.float32) - bgr.min(2), (7, 7))
    flat = (v < 60) & (m > 90) & (m < 246) & (sat < 56)
    if not flat.any():
        return []
    # ما حوله مختلف عنه من كل جهة: يُسقط الأزرار والمساحات المتجانسة قبل التحقق
    soft, apart = cv2.blur(g, (3, 3)), np.zeros_like(g)
    for a in ANGLES[::2]:
        shift = np.float32([[1, 0, -11 * np.cos(a)], [0, 1, -11 * np.sin(a)]])
        apart += np.abs(cv2.warpAffine(soft, shift, (g.shape[1], g.shape[0]), borderMode=cv2.BORDER_REPLICATE) - m) > 9
    score = np.where(flat & (apart >= (5 if loose else 7)), apart * 100 - v, 0).astype(np.float32)
    score[:24] = 0
    out = []
    for _ in range(14):
        y, x = np.unravel_index(int(score.argmax()), score.shape)
        if score[y, x] <= 0:
            break
        q, cx, cy = finger(big, x * 2, y * 2, loose)
        if q:
            out.append((cx // 2, cy // 2, q))
        score[max(0, y - 5):y + 6, max(0, x - 5):x + 6] = 0
    return out


def track(cands, t):
    """يصل النقاط في مسارات، ويرمي ما ثبت طويلًا (عنصر في الواجهة لا إصبع)."""
    live, done = [], []
    for i, cs in enumerate(cands):
        cs = list(cs)
        for tr in live[:]:
            j, (x, y) = tr[-1][0], tr[-1][1:3]
            near = [c for c in cs if np.hypot(c[0] - x, c[1] - y) < 26 + 900 * (t[i] - t[j])]
            if near:
                c = min(near, key=lambda c: np.hypot(c[0] - x, c[1] - y))
                tr.append((i, c[0], c[1])); cs.remove(c)
            elif t[i] - t[j] > 0.07:
                live.remove(tr); done.append(tr)
        live += [[(i, c[0], c[1])] for c in cs]
    done += live
    out = []
    for tr in done:
        if len(tr) < 2:
            continue
        p = np.array([q[1:3] for q in tr], float)
        dur, path = t[tr[-1][0]] - t[tr[0][0]], np.hypot(*np.diff(p, axis=0).T).sum()
        reach = np.hypot(*(p.max(0) - p.min(0)))
        if dur > 2.2 and reach < 10:
            continue
        out.append({'a': tr[0][0], 'b': tr[-1][0], 'pts': tr, 'dur': dur, 'reach': reach, 'path': path})
    # إصبع واحد في اللحظة: عند التداخل يبقى الأطول والأوضح
    chosen = []
    for tr in sorted(out, key=lambda r: -len(r['pts'])):
        if all(tr['b'] < c['a'] or tr['a'] > c['b'] for c in chosen):
            chosen.append(tr)
    return sorted(chosen, key=lambda r: r['a'])


def main():
    args = [a for a in sys.argv[1:] if not a.startswith('--')]
    path, out = args[0], (args[1] if len(args) > 1 else os.path.splitext(args[0])[0] + '-watch')
    want = int(sys.argv[sys.argv.index('--story') + 1]) if '--story' in sys.argv else 24
    os.makedirs(out, exist_ok=True)
    t = probe(path)
    small, color, cands, bigs = [], [], [], []
    for big, f in frames(path):
        cands.append(dots(big, f))
        bigs.append(cv2.imencode('.jpg', big, [cv2.IMWRITE_JPEG_QUALITY, 92])[1])
        small.append(cv2.cvtColor(cv2.resize(f, (W // 2, f.shape[0] // 2), interpolation=cv2.INTER_AREA), cv2.COLOR_BGR2GRAY))
        color.append(cv2.imencode('.jpg', f, [cv2.IMWRITE_JPEG_QUALITY, 82])[1])
    n = min(len(small), len(t)); t = t[:n]; S = np.stack(small[:n]).astype(np.int16); cands = cands[:n]
    H = S.shape[1]
    # لمسة فوق صورة مزدحمة تفوت الشرط الصارم: كل تغيّر بلا لمسة قبله يُبحث قبله بشرط ألين
    touch = track(cands, t)
    jump = np.zeros(n)
    for i in range(1, n):
        d = np.abs(S[i] - S[i - 1]); jump[i] = (d[11:H - 8] > 7).mean() * 100
    for i in range(3, n):
        if jump[i] > 3 and jump[max(1, i - 4):i].max() < 1.5 and not any(t[q['a']] - 0.05 <= t[i] <= t[q['b']] + 0.7 for q in touch):
            for k in range(i, max(-1, i - 40), -1):
                if t[i] - t[k] > 0.55:
                    break
                if not cands[k]:
                    cands[k] = dots(cv2.imdecode(bigs[k], 1), cv2.resize(cv2.imdecode(bigs[k], 1), (W, H * 2), interpolation=cv2.INTER_AREA), loose=True)
    touch = track(cands, t)
    # قناع الإصبع: تغيّر النقطة نفسها ليس ردًا من التطبيق
    where = {}
    for k, tr in enumerate(touch):
        for i, x, y in tr['pts']:
            where.setdefault(i, []).append((x // 2, y // 2))
    change = np.zeros(n); box = [None] * n
    for i in range(1, n):
        d = np.abs(S[i] - S[i - 1]); d[:11] = 0; d[H - 8:] = 0
        for x, y in where.get(i, []) + where.get(i - 1, []):
            d[max(0, y - 9):y + 10, max(0, x - 9):x + 10] = 0
        hot = d > 7
        change[i] = hot.mean() * 100
        if change[i] > 0.15:
            ys, xs = np.where(hot); box[i] = [int(np.percentile(xs, 2)) * 2, int(np.percentile(ys, 2)) * 2, int(np.percentile(xs, 98)) * 2, int(np.percentile(ys, 98)) * 2]
    light = S[:, 20:H - 12].mean((1, 2))
    gap = np.diff(t, prepend=t[0]); beat = float(np.median(gap[1:]))
    moves = change > 0.15

    events = []
    def add(kind, a, b, text, weight):
        events.append({'kind': kind, 't': round(float(a), 2), 'ms': int(round((b - a) * 1000)), 'text': text, 'weight': weight})
    # ١ اللمسات والرد
    taps = []
    for tr in touch:
        a, b = tr['a'], tr['b']; x, y = tr['pts'][0][1:3]
        kind = 'ضغطة' if tr['reach'] < 14 and tr['dur'] < 0.45 else 'ضغط مطوّل' if tr['reach'] < 14 else 'سحب'
        first = next((i for i in range(a + 1, n) if moves[i]), None)
        late = (t[first] - t[a]) if first is not None else None
        busy = moves[max(0, a - 2):a + 1].any()
        taps.append({'t': round(float(t[a]), 2), 'kind': kind, 'x': int(x * 2), 'y': int(y * 2), 'dur_ms': int(tr['dur'] * 1000), 'answer_ms': None if late is None else int(late * 1000), 'while_moving': bool(busy)})
        if kind == 'ضغطة' and not busy and (late is None or late > 0.3):
            add('ضغطة بلا رد', t[a], t[a] + (late if late is not None else t[-1] - t[a]), f"عند ({x * 2},{y * 2})", 3)
        if kind == 'سحب':
            # الإصبع يمشي والصفحة واقفة
            i = a
            while i < b:
                if not moves[i + 1]:
                    j = i + 1
                    while j < b and not moves[j + 1]:
                        j += 1
                    p = [q for q in tr['pts'] if i <= q[0] <= j]
                    went = np.hypot(p[-1][1] - p[0][1], p[-1][2] - p[0][2]) if len(p) > 1 else 0
                    if went > 24 and t[j] - t[i] > 0.1:
                        add('الإصبع يمشي والصفحة واقفة', t[i], t[j], f"{int(went * 2)} بكسل بلا رد", 4)
                    i = j
                i += 1
    # يعيد الضغطة نفسها: أوضح شكوى في المقطع، ولو تغيّر لون الزر (ذاك من المتصفح لا من التطبيق)
    press = [q for q in taps if q['kind'] != 'سحب']
    k = 0
    while k < len(press):
        m = k
        while m + 1 < len(press) and abs(press[m + 1]['x'] - press[k]['x']) < 70 and abs(press[m + 1]['y'] - press[k]['y']) < 70 and press[m + 1]['t'] - press[m]['t'] < 4:
            a, b = np.searchsorted(t, [press[m]['t'] + 0.05, press[m + 1]['t']])
            if change[a:b].max(initial=0) > 18:
                break  # انتقلت الشاشة بينهما: ضغطتان لا إعادة
            m += 1
        if m - k >= 2:
            add('يعيد الضغط والشاشة مكانها', press[k]['t'], press[m]['t'], f"{m - k + 1} ضغطات عند ({press[k]['x']},{press[k]['y']})", 5)
        k = m + 1
    # ٢ التقطيع: توقف داخل حركة جارية
    i = 1
    while i < n:
        if not moves[i]:
            i += 1; continue
        j = i
        while j + 1 < n and (moves[j + 1] or (j + 2 < n and moves[j + 2] and t[j + 2] - t[j] < 0.12)):
            j += 1
        for k in range(i + 2, j + 1):
            hold = gap[k] if moves[k] else 0
            m = k - 1
            while m > i and not moves[m]:
                hold += gap[m]; m -= 1
            if hold > max(0.066, beat * 2.4) and change[k] > 1.2 and change[max(i, m)] > 0.6:
                add('تقطيع', t[k] - hold, t[k], f"قفز {change[k]:.0f}% من الشاشة بعدها", 2 if hold < 0.12 else 3)
        i = j + 1
    # ٣ السواد
    i = 1
    while i < n - 2:
        hi = light[i]
        k = i + 1
        while k < n and t[k] - t[i] < 0.9:
            if hi > 14 and light[k] < hi * 0.45:
                e = next((m for m in range(k, n) if t[m] - t[i] < 1.3 and light[m] > max(light[k] * 1.8, hi * 0.6)), None)
                if e:
                    lo = int(np.argmin(light[i:e + 1])) + i
                    add('سواد', t[i], t[e], f"إضاءة {hi:.0f} ثم {light[lo]:.0f} ثم {light[e]:.0f}", 2); i = e
                break
            k += 1
        i += 1
    # ٤ ما ظهر وحده: تغيّر في منطقة محدودة بعد سكون، ولا لمسة قبله بثانية
    last = -9
    for i in range(2, n):
        if moves[i] and not moves[max(1, i - 6):i].any() and t[i] - last > 0.5:
            near = [q for q in touch if t[q['a']] - 0.02 <= t[i] <= t[q['b']] + 1.0]
            if not near and change[i] > 0.5:
                e = i
                while e + 1 < n and moves[e + 1]:
                    e += 1
                add('ظهر وحده', t[i], t[e], f"{change[i:e + 1].max():.0f}% من الشاشة في {box[i]}", 1)
            last = t[i]
    events.sort(key=lambda e: e['t'])
    merged = []
    for e in events:
        if merged and merged[-1]['kind'] == e['kind'] and e['t'] - (merged[-1]['t'] + merged[-1]['ms'] / 1000) < 0.05:
            merged[-1]['ms'] = int((e['t'] - merged[-1]['t']) * 1000) + e['ms']; continue
        merged.append(e)
    events = merged
    # القصة: شاشة بعد كل سكون، وعند كل عيب
    marks = {0: 'البداية'}
    still = 0
    for i in range(1, n):
        if moves[i]:
            still = 0
        else:
            still += gap[i]
            if still > 0.22 and not any(abs(t[i] - t[m]) < 0.35 for m in marks):
                marks[i] = 'سكون'
    for e in sorted(events, key=lambda e: -e['weight'] * (100 + e['ms']))[:want // 2]:
        i = int(np.searchsorted(t, e['t'] + e['ms'] / 2000)); marks[min(i, n - 1)] = e['kind']
    keep = sorted(marks)
    while len(keep) > want:
        quiet = [m for m in keep if marks[m] == 'سكون']
        if not quiet:
            keep = keep[:want]; break
        d = {m: min(abs(t[m] - t[o]) for o in keep if o != m) for m in quiet}; keep.remove(min(d, key=d.get))
    code = {'البداية': 'start', 'سكون': 'still', 'ضغطة بلا رد': 'NO ANSWER', 'الإصبع يمشي والصفحة واقفة': 'FROZEN', 'يعيد الضغط والشاشة مكانها': 'TAPS IGNORED', 'تقطيع': 'STUTTER', 'سواد': 'DARK', 'ظهر وحده': 'popped'}
    cells = []
    for m in keep:
        im = cv2.resize(cv2.imdecode(color[m], 1), (230, int(230 * color_h(color[m]))))
        for x, y in where.get(m, []):
            cv2.circle(im, (int(x * 2 * 230 / W), int(y * 2 * 230 / W)), 12, (0, 0, 255), 2)
        bar = np.zeros((26, 230, 3), np.uint8); hot = marks[m] not in ('سكون', 'البداية')
        cv2.putText(bar, f"{t[m]:.2f}s {code[marks[m]]}", (4, 18), cv2.FONT_HERSHEY_SIMPLEX, 0.5, (80, 80, 255) if hot else (220, 220, 220), 1, cv2.LINE_AA)
        cells.append(np.vstack([bar, im]))
    cols = 8; h = max(c.shape[0] for c in cells); sheet = []
    for r in range(0, len(cells), cols):
        row = [cv2.copyMakeBorder(c, 0, h - c.shape[0], 0, 4, cv2.BORDER_CONSTANT) for c in cells[r:r + cols]]
        row += [np.zeros_like(row[0])] * (cols - len(row)); sheet.append(np.hstack(row))
    cv2.imwrite(f'{out}/story.jpg', np.vstack(sheet), [cv2.IMWRITE_JPEG_QUALITY, 84])
    total = float(t[-1] - t[0]); moving = float(gap[moves].sum())
    ans = [q['answer_ms'] for q in taps if q['kind'] == 'ضغطة' and not q['while_moving'] and q['answer_ms'] is not None]
    summary = {'seconds': round(total, 1), 'frames': n, 'beat_ms': round(beat * 1000, 1), 'touches': len(taps), 'taps': sum(q['kind'] == 'ضغطة' for q in taps), 'answer_median_ms': int(np.median(ans)) if ans else None, 'answer_worst_ms': max(ans) if ans else None,
               'moving_seconds': round(moving, 1), **{k: {'n': sum(e['kind'] == k for e in events), 'ms': sum(e['ms'] for e in events if e['kind'] == k)} for k in ('يعيد الضغط والشاشة مكانها', 'ضغطة بلا رد', 'الإصبع يمشي والصفحة واقفة', 'تقطيع', 'سواد', 'ظهر وحده')}}
    json.dump({'summary': summary, 'touches': taps, 'events': events}, open(f'{out}/report.json', 'w'), ensure_ascii=False, indent=1)
    print(json.dumps(summary, ensure_ascii=False))
    for e in events:
        print(f"{e['t']:6.2f}ث  {e['ms']:5d}ms  {e['kind']}: {e['text']}")


def color_h(jpg):
    im = cv2.imdecode(jpg, 0)
    return im.shape[0] / im.shape[1]


if __name__ == '__main__':
    main()
