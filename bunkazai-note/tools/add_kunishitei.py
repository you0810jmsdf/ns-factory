# -*- coding: utf-8 -*-
"""隣接都県の国宝・重要文化財（建造物）を bunkazai.json に足す。

使い方（build_data.py で印西市の分を作ったあとに実行する）:
  python tools/add_kunishitei.py bunkazai.json tools/kunishitei_102_kanto3.json tools/kunishitei_desc.json tools/kunishitei_texts.json

- kunishitei_102_kanto3.json : 文化庁 国指定文化財等データベースの一覧（CSV出力を棟ごとにまとめたもの）
- kunishitei_desc.json       : 各件の詳細ページから取った ふりがな・年代など（解説文の原文は表示に使わない）
- kunishitei_texts.json      : 解説文を自分の言葉で書き直した要約・施設名・クイズ
同じ都県の分は毎回入れ替える（何度実行しても重複しない）。
"""
import io, json, os, re, sys

out_path, list_path, desc_path, text_path = sys.argv[1:5]
ACCESSED = '2026-12-10'
DETAIL = 'https://kunishitei.bunka.go.jp/heritage/detail/102/'
PUBLISHER = '文化庁 国指定文化財等データベース'
AREAS = [
    {'id': 'ibaraki', 'pref': '茨城県'},
    {'id': 'saitama', 'pref': '埼玉県'},
    {'id': 'tokyo', 'pref': '東京都'},
]
AREA_OF = {a['pref']: a['id'] for a in AREAS}
VIEW = {'ibaraki': 1.5, 'saitama': 1.2, 'tokyo': 1.0}
# 一覧の位置が明らかに違う件（所在地から置き直した目安の位置）
FIX_POS = {'2161': (36.3724, 140.4688)}   # 板塔婆：一覧の位置が奈良にあるため、所在地（水戸市泉町）の目安へ

def load(p):
    return json.load(io.open(p, encoding='utf-8'))

data = load(out_path)
rows = load(list_path)['rows']
desc = load(desc_path)
texts = load(text_path)

def era_ja(s):
    out = []
    for p in s.split('・'):
        m = re.match(r'(.+?)(前期|中期|後期|末期)?$', p)
        base, suf = m.group(1), m.group(2) or ''
        out.append(base + '時代' + suf)
    return '・'.join(out)

def wareki(ymd):
    v = int(ymd)
    for start, name, base in [(20190501, '令和', 2018), (19890108, '平成', 1988), (19261225, '昭和', 1925), (19120730, '大正', 1911), (0, '明治', 1867)]:
        if v >= start:
            y = v // 10000 - base
            return '%s%s年' % (name, '元' if y == 1 else y)

def city_of(addr, pref):
    rest = addr[len(pref):] if addr.startswith(pref) else addr
    m = re.match(r'(.{1,6}?[市区])', rest) or re.match(r'.+?郡(.+?[町村])', rest)   # 東村山市を「東村」と切らないよう、市・区を先に見る
    return m.group(1) if m else ''

keep = [s for s in data['shrines'] if s.get('area') not in AREA_OF.values()]
sources = [x for x in data['sources'] if not str(x['id']).startswith('kuni-')]
items, missing = [], []
for (pref, name, iid, shubetsu, cls, jidai, jd, kd, addr, lat, lon, bld) in rows:
    t = texts.get(iid)
    if not t:
        missing.append(name); continue
    d = desc.get(iid, {})
    sid = 'kuni-' + iid.lstrip('0')
    lat, lon = FIX_POS.get(iid, (float(lat), float(lon)))
    year = re.match(r'\d{3,4}', d.get('seireki', '') or '')
    designation = '国宝' if cls == '国宝' else '国指定'
    direct = cls == '国宝' and not kd      # 国宝の指定日が空＝重要文化財を経ずに、その日に国宝へ（迎賓館赤坂離宮）
    if direct:
        kd = jd
    hist = [{'type': 'fact', 'when': era_ja(jidai), 'text': 'つくられた時期：' + era_ja(jidai) + ('（%s年ごろ）' % year.group(0) if year else ''), 'src': [sid]},
            {'type': 'fact', 'when': wareki(jd), 'text': '%sに、国の重要文化財に指定された。' % wareki(jd), 'src': [sid]}]
    if direct:
        hist.pop()
    if kd:
        hist.append({'type': 'fact', 'when': wareki(kd), 'text': '%sに、国宝に指定された。' % wareki(kd), 'src': [sid]})
    sources.append({'id': sid, 'label': '文化庁', 'title': '「%s」' % name, 'publisher': PUBLISHER, 'url': DETAIL + iid, 'accessed': ACCESSED})
    items.append({
        'id': 'kuni-' + iid.lstrip('0'), 'area': AREA_OF[pref], 'name': name, 'reading': d.get('yomi', ''),
        'pref': pref, 'city': city_of(addr, pref), 'lat': round(lat, 6), 'lon': round(lon, 6),
        'designation': designation, 'kind': '建造物', 'era': era_ja(jidai),
        'era_year': int(year.group(0)) if year else None,
        'designated': wareki(kd) if kd else wareki(jd),
        'facility': t.get('facility', ''), 'deity_ids': [],
        'summary': {'text': t['summary'], 'status': 'verified', 'src': [sid]},
        'history': hist, 'highlights': [], 'quiz': t['quiz'],
        'address': {'text': addr, 'src': [sid]},
        'photo': ({'kind': 'ai', 'src': '../assets/generated/%s.jpg' % ('kuni-' + iid.lstrip('0')), 'note': 'AIが描いたイメージ図です。実物を写した写真ではありません。'}
                  if os.path.exists(os.path.join(os.path.dirname(os.path.abspath(out_path)), 'assets', 'generated', 'kuni-%s.jpg' % iid.lstrip('0'))) else {'kind': 'placeholder'}),
        'checked': ACCESSED,
    })

areas = [a for a in data['areas'] if a['id'] not in AREA_OF.values()]
for a in AREAS:
    mine = [s for s in items if s['area'] == a['id']]
    if not mine:
        continue
    lat = sorted(s['lat'] for s in mine)[len(mine) // 2]
    lon = sorted(s['lon'] for s in mine)[len(mine) // 2]
    areas.append({'id': a['id'], 'name': '国宝・重文（建造物）', 'short': a['pref'], 'pref': a['pref'], 'lat': lat, 'lon': lon, 'view': VIEW[a['id']]})

data['shrines'] = keep + items
data['areas'] = areas
data['sources'] = sources
data['note'] = ('千葉県印西市の指定・登録文化財と、茨城県・埼玉県・東京都の国宝・重要文化財（建造物）。'
                '印西市の分は印西市の公式ページ、都県の分は文化庁「国指定文化財等データベース」をもとに要約したもの（各件の出典を参照）。位置は目安。')
io.open(out_path, 'w', encoding='utf-8').write(json.dumps(data, ensure_ascii=False, indent=1) + '\n')
print(len(keep), 'kept +', len(items), 'added;', 'missing texts:', len(missing), missing[:5])
