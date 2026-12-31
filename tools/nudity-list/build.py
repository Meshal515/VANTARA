#!/usr/bin/env python3
"""سجل الأنمي الذي فيه عري واضح (قرار المالك، 31 ديسمبر 2026): يُحذف من التطبيق كله، في أي كتالوج وبأي اسم.

    python3 tools/nudity-list/build.py <مجلد الخام> [--pull]

يكتب apps/web/lib/nudity-list.js: أرقام كل عمل في AniList وMyAnimeList وKitsu وIMDb وTMDB وTVDB، وبصمة كل اسم من أسمائه (لا الأسماء نفسها).
`--pull` يسحب الخام من جديد (نحو عشر دقائق: حد AniList ثلاثون طلبًا في الدقيقة).

الحكم، من مصدرين مستقلين لا من وسم واحد (وسم AniList وحده يخطئ: رتبة 79 صوت واحد، وفيها Lyrical Nanoha):
  1. للكبار (isAdult): كله.
  2. إيتشي، والتصنيف العمري في Kitsu سببه العري ("Mild Nudity")، أو وسم العري 70 فأكثر (إلا 79: قيمة صوت واحد). ويتبعه كل أجزاء سلسلته.
  3. ما في STAYS يبقى، وما ليس إيتشي يبقى (Berserk، End of Evangelion، NANA: لقطة في قصة لا عمل قائم على العري) إلا EXTRA.
"""
import base64, json, re, sys, time, unicodedata, urllib.error, urllib.request
from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
RAW = Path(sys.argv[1])
CLEAR, ONE_VOTE = 70, 79
# وسم العري فيها كثير وليس فيها عري (مغطى أو مزاح)، أو قرارها عند المالك أن تبقى
STAYS = re.compile('|'.join([
    r'mushoku\s*tensei', r'jobless\s*reincarnation', 'konosuba', r'kono\s*subarashii', r'no\s*game,?\s*no\s*life', r'kill\s*la\s*kill', r'food\s*wars', r'shokugeki\s*no\s*souma',
    r'(?:bake|nise|neko|onimo|tsuki|owari|koimo|hana|kizu|koyomi)monogatari', r'monogatari\s*series', r'(?<!sin:\s)nanatsu\s*no\s*taizai', r'the\s*seven\s*deadly\s*sins',
    r'tensei\s*shitara\s*slime', r'reincarnated\s*as\s*a\s*slime', 'kaguya-?sama', r'crayon\s*shin',
]), re.I)
EXTRA = {98460}  # Devilman Crybaby: ليس مصنفًا إيتشي، وعريه الجنسي صريح في كل حلقة
MAPPING = 'https://raw.githubusercontent.com/Fribb/anime-lists/master/anime-list-full.json'
YEARS = [(0, 19900000), (19900000, 20000000), (20000000, 20060000), (20060000, 20100000), (20100000, 20140000), (20140000, 20180000), (20180000, 20220000), (20220000, 20990000)]
FIELDS = 'id idMal isAdult format popularity genres title{romaji english native} synonyms tags{name rank}'


def fetch(url, body=None, tries=9):
    head = {'User-Agent': 'CatalogCheck/1.0', 'Accept': 'application/vnd.api+json' if 'kitsu' in url else 'application/json', 'Content-Type': 'application/json'}
    for i in range(tries):
        try:
            return json.loads(urllib.request.urlopen(urllib.request.Request(url, json.dumps(body).encode() if body else None, head), timeout=40).read())
        except urllib.error.HTTPError as e:
            if e.code == 400: raise SystemExit(e.read()[:300])
            time.sleep(int(e.headers.get('Retry-After') or 4) + 1)
        except Exception: time.sleep(3 + i)
    raise SystemExit('لا رد: ' + url[:80])


def anilist(name, cond, slices=YEARS, sort='ID', pages=100):
    out = {}
    for a, b in slices:
        for p in range(1, pages + 1):
            when = 'startDate_greater:%d,startDate_lesser:%d,' % (a, b) if b else ''
            page = fetch('https://graphql.anilist.co', {'query': '{Page(page:%d,perPage:50){pageInfo{hasNextPage} media(type:ANIME,sort:%s,%s%s){%s}}}' % (p, sort, when, cond, FIELDS)})['data']['Page']
            out.update((m['id'], m) for m in page['media'])
            time.sleep(1.9)
            if not page['pageInfo']['hasNextPage']: break
        print(name, a, len(out), flush=True)
    (RAW / f'{name}.json').write_text(json.dumps(list(out.values()), ensure_ascii=False))


def pull():
    RAW.mkdir(parents=True, exist_ok=True)
    anilist('nudity', 'isAdult:false,tag:"Nudity"'); anilist('ecchi', 'isAdult:false,genre:"Ecchi"'); anilist('adult', 'isAdult:true')
    anilist('clean', 'isAdult:false', [(0, 0)], 'POPULARITY_DESC')
    (RAW / 'anime-list-full.json').write_text(json.dumps(fetch(MAPPING)))
    url = 'https://kitsu.io/api/edge/anime?filter[ageRating]=R&page[limit]=20&sort=id&fields[anime]=ageRatingGuide,titles,canonicalTitle&page[offset]='
    total = fetch(url + '0')['meta']['count']
    with ThreadPoolExecutor(3) as ex: rows = [d for j in ex.map(lambda o: fetch(url + str(o)), range(0, total, 20)) for d in j['data']]
    (RAW / 'kitsu.json').write_text(json.dumps({d['id']: d['attributes'] for d in rows}, ensure_ascii=False))


def plain(text):
    """الاسم كما يُقارن: حروف وأرقام فقط. ومثله حرفيًا `plainName` في nudity-gate.js."""
    t = unicodedata.normalize('NFKC', text or '').lower().replace('×', 'x')
    return ''.join(c for c in unicodedata.normalize('NFD', t) if unicodedata.category(c)[0] in 'LN')


def token(name):
    """FNV-1a بـ32 بت على وحدات UTF-16."""
    h = 0x811C9DC5
    raw = name.encode('utf-16-le')
    for i in range(0, len(raw), 2): h = ((h ^ (raw[i] | raw[i + 1] << 8)) * 0x01000193) & 0xFFFFFFFF
    return h


def pack(numbers):
    out, last = bytearray(), 0
    for n in sorted(set(numbers)):
        d, last = n - last, n
        while d > 127: out.append(d & 127 | 128); d >>= 7
        out.append(d)
    return base64.b64encode(bytes(out)).decode()


def main():
    if '--pull' in sys.argv: pull()
    load = lambda n: json.loads((RAW / f'{n}.json').read_text())
    works = {m['id']: m for n in ('nudity', 'ecchi', 'adult') for m in load(n)}
    table, kitsu = load('anime-list-full'), load('kitsu')
    row = {x['anilist_id']: x for x in table if x.get('anilist_id')}
    names = lambda m: [t for t in (*m['title'].values(), *(m.get('synonyms') or [])) if t]
    rank = lambda m: next((t['rank'] for t in m['tags'] if t['name'] == 'Nudity'), 0)
    guide = lambda i: (kitsu.get(str((row.get(i) or {}).get('kitsu_id'))) or {}).get('ageRatingGuide') or ''
    kept = lambda m: any(STAYS.search(t) for t in (m['title']['romaji'], m['title']['english']) if t)
    clear = lambda m: m['isAdult'] or m['id'] in EXTRA or ('Ecchi' in m['genres'] and not kept(m) and ((rank(m) >= CLEAR and rank(m) != ONE_VOTE) or bool(re.search(r'nud|ecchi|sex', guide(m['id']), re.I))))
    ban = {i for i, m in works.items() if clear(m)}
    # رقم يجمع سلسلة كاملة (IMDb وTMDB وTVDB) يُحجب حين يكون أكثر أعمالها الأساسية محجوبًا: حلقة خاصة عارية لا تحذف سلسلة نظيفة
    groups, members = defaultdict(lambda: [[], []]), defaultdict(set)
    for x in table:
        i = x.get('anilist_id')
        if not i: continue
        tm = x.get('themoviedb_id') or {}
        keys = [('imdb', int(t[2:])) for t in x.get('imdb_id') or [] if re.fullmatch(r'tt\d+', t or '')] + [(k, int(n)) for k in ('tv', 'movie') for n in (tm[k] if isinstance(tm.get(k), list) else [tm[k]] if tm.get(k) else [])] + ([('tvdb', int(x['tvdb_id']))] if x.get('tvdb_id') else [])
        for k in keys: groups[k][x.get('type') not in ('TV', 'MOVIE', 'ONA')].append(i in ban); members[k].add(i)
    shared = lambda kind: [n for k, n in shut if k == kind]
    shut = {k for k, (main_, side) in groups.items() if sum(main_ or side) * 2 > len(main_ or side)}
    ban |= {i for k in shut if k[0] in ('imdb', 'tv') for i in members[k] if i in works and not kept(works[i])}
    clean_names = {plain(t) for m in load('clean') if m['id'] not in ban for t in names(m)} | {plain(t) for i, m in works.items() if i not in ban for t in names(m)}
    usable = lambda p: len(p) >= (4 if re.search(r'[^\x00-\x7f]', p) else 6)
    mine = {plain(t) for i in ban for t in names(works[i])}
    keep_names = {p for p in mine if usable(p) and p not in clean_names}
    lists = {
        'anilist': ban, 'mal': [works[i]['idMal'] for i in ban if works[i]['idMal']], 'kitsu': [row[i]['kitsu_id'] for i in ban if (row.get(i) or {}).get('kitsu_id')],
        'imdb': shared('imdb'), 'tv': shared('tv'), 'movie': shared('movie'), 'tvdb': shared('tvdb'), 'names': [token(p) for p in keep_names],
    }
    body = ''.join(f"  {k}: '{pack(v)}',\n" for k, v in lists.items())
    (ROOT / 'apps/web/lib/nudity-list.js').write_text(
        '// مولَّد: tools/nudity-list/build.py. لا يُعدَّل باليد. أرقام مرتبة بفروقها، وأسماء ببصماتها.\n'
        f"export const NUDITY_LIST = Object.freeze({{\n  built: '{time.strftime('%Y-%m-%d')}', works: {len(ban)},\n{body}}});\n")
    print('الأعمال', len(ban), {k: len(set(v)) for k, v in lists.items()}, 'أسماء تُركت لأن عملًا نظيفًا يحملها', len(mine & clean_names))
    (RAW / 'decision.json').write_text(json.dumps(sorted(((works[i]['popularity'], works[i]['title']['romaji']) for i in ban if not works[i]['isAdult']), reverse=True), ensure_ascii=False))
    (RAW / 'left-names.json').write_text(json.dumps(sorted(mine & clean_names), ensure_ascii=False))


main()
