# -*- coding: utf-8 -*-
"""国宝・重要文化財（建造物）を bunkazai.json に足す。

使い方（build_data.py で印西市の分を作ったあとに実行する。一覧・詳細・文はカンマ区切りで複数渡せる）:
  python tools/add_kunishitei.py bunkazai.json \
    tools/kunishitei_102_kanto3.json,tools/kunishitei_102_kokuho44.json \
    tools/kunishitei_desc.json,tools/kunishitei_desc_kokuho44.json \
    tools/kunishitei_texts.json,tools/kunishitei_texts_kokuho44.json

- kunishitei_102_*.json : 文化庁 国指定文化財等データベースの一覧（CSV出力を棟ごとにまとめたもの）
- kunishitei_desc*.json : 各件の詳細ページから取った ふりがな・年代など（解説文の原文は表示に使わない）
- kunishitei_texts*.json: 解説文を自分の言葉で書き直した要約・施設名・クイズ
茨城・埼玉・東京は都県ごと、ほかは地方ごと（京都・奈良・滋賀は府県ごと）にまとめる。
国の分は毎回すべて入れ替える（何度実行しても重複しない）。
"""
import io, json, os, re, sys

out_path = sys.argv[1]
list_paths, desc_paths, text_paths = (a.split(',') for a in sys.argv[2:5])
ACCESSED = '2026-12-10'
DETAIL = 'https://kunishitei.bunka.go.jp/heritage/detail/102/'
PUBLISHER = '文化庁 国指定文化財等データベース'
# (地域id, 地図の札・戻るボタンに出す名前, 地域の名前, 寄ったときの距離, 都道府県)
AREAS = [
    ('ibaraki', '茨城県', '国宝・重文（建造物）', 1.5, ['茨城県']),
    ('saitama', '埼玉県', '国宝・重文（建造物）', 1.2, ['埼玉県']),
    ('tokyo', '東京都', '国宝・重文（建造物）', 1.0, ['東京都']),
    ('hokkaido', '北海道', '国宝・重文（建造物）', 4.5, ['北海道']),
    ('tohoku', '東北', '国宝・重文（建造物）', 4.5, ['青森県', '岩手県', '宮城県', '秋田県', '山形県', '福島県']),
    ('chiba', '千葉県', '国宝・重文（建造物）', 1.3, ['千葉県']),
    ('tochigi', '栃木県', '国宝・重文（建造物）', 1.5, ['栃木県']),
    ('gunma', '群馬県', '国宝・重文（建造物）', 1.5, ['群馬県']),
    ('kanagawa', '神奈川県', '国宝・重文（建造物）', 1.0, ['神奈川県']),
    ('hokuriku', '北陸', '国宝・重文（建造物）', 3.0, ['新潟県', '富山県', '石川県', '福井県']),
    ('koshin', '甲信', '国宝・重文（建造物）', 2.2, ['山梨県', '長野県']),
    ('chubu', '東海', '国宝・重文（建造物）', 2.2, ['岐阜県', '静岡県', '愛知県']),
    ('shiga', '滋賀県', '国宝・重文（建造物）', 1.3, ['滋賀県']),
    ('kyoto', '京都府', '国宝・重文（建造物）', 0.9, ['京都府']),
    ('nara', '奈良県', '国宝・重文（建造物）', 0.9, ['奈良県']),
    ('kinki', '近畿', '国宝・重文（建造物）', 2.2, ['三重県', '大阪府', '兵庫県', '和歌山県']),
    ('chugoku', '中国', '国宝・重文（建造物）', 3.0, ['鳥取県', '島根県', '岡山県', '広島県', '山口県']),
    ('shikoku', '四国', '国宝・重文（建造物）', 2.2, ['徳島県', '香川県', '愛媛県', '高知県']),
    ('kyushu', '九州', '国宝・重文（建造物）', 3.0, ['福岡県', '佐賀県', '長崎県', '熊本県', '大分県', '宮崎県', '鹿児島県']),
]
AREA_OF = {p: a[0] for a in AREAS for p in a[4]}
KUNI_AREAS = {a[0] for a in AREAS} | {'kanto'}   # kanto は 12-10 夜の一時的な地域（関東の国宝）。県ごとに分けたので消す
LAT_MIN = 30.0   # 地図の範囲（map.js の LAT0）。沖縄はこの外なので入れない
# 一覧の位置が明らかに違う件（所在地から置き直した目安の位置）
FIX_POS = {'2161': (36.3724, 140.4688)}   # 板塔婆：一覧の位置が奈良にあるため、所在地（水戸市泉町）の目安へ

def load(p):
    return json.load(io.open(p, encoding='utf-8'))

data = load(out_path)
rows = [r for p in list_paths for r in load(p)['rows']]
desc, texts = {}, {}
for p in desc_paths: desc.update(load(p))
for p in text_paths: texts.update(load(p))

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
    m = m or re.match(r'(?:八丈島)?(.{1,4}?[町村])', rest)   # 郡の無い町村（東京都大島町・八丈町など）
    return m.group(1) if m else ''

keep = [s for s in data['shrines'] if s.get('area') not in KUNI_AREAS]
sources = [x for x in data['sources'] if not str(x['id']).startswith(('kuni-', 'den-', 'shi-', 'mei-', 'mn-', 'si-', 'tn-', 'kr-', 'tr-', 'mz-', 'rz-', 'mk-', 'bk-', 'bm-', 'bt-'))]
items, missing, outside, seen = [], [], [], set()
for (pref, name, iid, shubetsu, cls, jidai, jd, kd, addr, lat, lon, bld) in rows:
    if iid in seen:
        continue
    seen.add(iid)
    if pref not in AREA_OF:   # 2府県にまたがる件（琵琶湖疏水施設など）は、最初に出てくる府県に置く
        pref = min((p for p in AREA_OF if p in pref + addr), key=lambda p: (pref + addr).find(p), default=pref)
    lat, lon = FIX_POS.get(iid, (float(lat), float(lon)))
    if lat < LAT_MIN or pref not in AREA_OF:
        outside.append(name); continue
    t = texts.get(iid)
    if not t:
        missing.append(name); continue
    d = desc.get(iid, {})
    sid = 'kuni-' + iid.lstrip('0')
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

# 重要伝統的建造物群保存地区（重伝建）：5番目・6番目の引数（一覧と書き直した文）。区分は「国選定」、種別は「町並み」
DEN_DETAIL = 'https://kunishitei.bunka.go.jp/heritage/detail/103/'
if len(sys.argv) > 6:
    den_rows = load(sys.argv[5])['rows']
    den_texts = load(sys.argv[6])
    for r in den_rows:
        if r['lat'] < LAT_MIN:
            outside.append(r['name']); continue
        pref = next((p for p in AREA_OF if r['addr'].startswith(p)), '')
        t = den_texts.get(r['id'])
        if not pref or not t:
            missing.append(r['name']); continue
        sid = 'den-' + r['id'].lstrip('0')
        sources.append({'id': sid, 'label': '文化庁', 'title': '「%s」' % r['name'], 'publisher': PUBLISHER, 'url': DEN_DETAIL + r['id'], 'accessed': ACCESSED})
        items.append({
            'id': sid, 'area': AREA_OF[pref], 'name': r['name'], 'reading': r['yomi'],
            'pref': pref, 'city': city_of(r['addr'], pref) or (re.match(r'(.{1,5}?[町村])', r['addr'][len(pref):]) or [''])[0], 'lat': round(r['lat'], 6), 'lon': round(r['lon'], 6),
            'designation': '国選定', 'kind': '町並み', 'era': '', 'era_year': None,
            'designated': wareki(r['selected']),
            'facility': t.get('facility', ''), 'deity_ids': [],
            'summary': {'text': t['summary'], 'status': 'verified', 'src': [sid]},
            'history': [{'type': 'fact', 'when': wareki(r['selected']), 'text': '%sに、重要伝統的建造物群保存地区に選ばれた（種別：%s%s）。' % (wareki(r['selected']), r['shubetsu'], '・面積 ' + r['area_ha'] if r['area_ha'] else ''), 'src': [sid]}],
            'highlights': [], 'quiz': t['quiz'],
            'address': {'text': r['addr'], 'src': [sid]},
            'photo': ({'kind': 'ai', 'src': '../assets/generated/%s.jpg' % sid, 'note': 'AIが描いたイメージ図です。実物を写した写真ではありません。'}
                      if os.path.exists(os.path.join(os.path.dirname(os.path.abspath(out_path)), 'assets', 'generated', '%s.jpg' % sid)) else {'kind': 'placeholder'}),
            'checked': ACCESSED,
        })

# 特別史跡（7・8番目の引数）・特別名勝（9・10番目）・名勝（11・12番目）・史跡（13・14番目）・天然記念物（15・16番目、特別天然記念物をふくむ）・重要文化的景観と登録記念物（17・18番目）・登録有形文化財（建造物）（19・20番目）・重要有形／無形民俗文化財（21・22番目）・登録有形民俗文化財（23・24番目）・無形の文化財を伝わる土地に置いたもの（25・26番目）・外に置かれた美術工芸品（石燈籠・梵鐘・磨崖仏など。27・28番目）：一覧と書き直した文。区分は「国指定」、種別は「特別史跡」「特別名勝」
SHI_DETAIL = 'https://kunishitei.bunka.go.jp/heritage/detail/401/'
for ai, prefix, kname, base in [(7, 'shi-', '特別史跡', '史跡'), (9, 'mei-', '特別名勝', '名勝'), (11, 'mn-', '名勝', '名勝'), (13, 'si-', '史跡', '史跡'), (15, 'tn-', '特別天然記念物', '天然記念物'), (17, 'kr-', '', ''), (19, 'tr-', '', ''), (21, 'mz-', '', ''), (23, 'rz-', '', ''), (25, 'mk-', '', ''), (27, 'bk-', '国宝', '重要文化財')]:
    if len(sys.argv) <= ai + 1:
        continue
    shi_texts = load(sys.argv[ai + 1])
    for r in load(sys.argv[ai])['rows']:
        t = shi_texts.get(r['id'])
        if r['lat'] < LAT_MIN or r['pref'] not in AREA_OF:
            outside.append(r['name']); continue
        if not t:
            missing.append(r['name']); continue
        sid = prefix + r['id'].lstrip('0')
        sources.append({'id': sid, 'label': '文化庁', 'title': '「%s」' % r['name'], 'publisher': PUBLISHER, 'url': r.get('url') or SHI_DETAIL + r['id'], 'accessed': ACCESSED})
        hist = r.get('hist_pre', []) + [{'type': 'fact', 'when': wareki(r['designated']), 'text': '%sに、国の%sに%sされた。' % (wareki(r['designated']), r.get('base', base), r.get('verb', '指定')), 'src': [sid]}]
        if r['special']:
            hist.append({'type': 'fact', 'when': wareki(r['special']), 'text': '%sに、%sに指定された。' % (wareki(r['special']), kname), 'src': [sid]})
        items.append({
            'id': sid, 'area': AREA_OF[r['pref']], 'name': r['name'], 'reading': r['yomi'],
            'pref': r['pref'], 'city': city_of(r['addr'], r['pref']), 'lat': round(r['lat'], 6), 'lon': round(r['lon'], 6),
            'designation': r.get('designation', '国指定'), 'kind': r.get('kind', kname), 'era': r.get('era', ''), 'era_year': r.get('era_year'),
            'designated': wareki(r['special'] or r['designated']),
            'facility': t.get('facility', ''), 'deity_ids': [],
            'summary': {'text': t['summary'], 'status': 'verified', 'src': [sid]},
            'history': hist, 'highlights': [], 'quiz': t['quiz'],
            'address': {'text': r['addr'] + r.get('addr_note', ''), 'src': [sid]},
            'photo': ({'kind': 'ai', 'src': '../assets/generated/%s.jpg' % sid, 'note': 'AIが描いたイメージ図です。実物を写した写真ではありません。'}
                      if os.path.exists(os.path.join(os.path.dirname(os.path.abspath(out_path)), 'assets', 'generated', '%s.jpg' % sid)) else {'kind': 'placeholder'}),
            'checked': ACCESSED,
        })

# 博物館・美術館など、国宝・重要文化財（美術工芸品）を保管する施設ごとにまとめた点（29番目の引数）。紹介文は文化庁のデータの件数と名称から組み立てたもの
for _ai in (29, 30):   # 29：博物館・美術館など、30：寺社ごとにまとめた所蔵品
  if len(sys.argv) > _ai:
    occ = {(round(s['lat'], 5), round(s['lon'], 5)) for s in keep + items}
    for r in load(sys.argv[_ai]):
        if r['lat'] < LAT_MIN or r['pref'] not in AREA_OF:
            outside.append(r['name']); continue
        sid = r.get('prefix', 'bm-') + r['key']
        lat, lon = r['lat'], r['lon']
        while (round(lat, 5), round(lon, 5)) in occ:   # 同じ点の建物（例：博物館の本館・寺の本堂）と重ならないよう少しずらす
            lat, lon = lat + 0.0006, lon + 0.0008
        occ.add((round(lat, 5), round(lon, 5)))
        sources.append({'id': sid, 'label': '文化庁', 'title': ('所有者「%s」の国宝・重要文化財（美術工芸品）' % r['fac']) if r.get('prefix') == 'bt-' else '保管施設「%s」の国宝・重要文化財（美術工芸品）' % r['name'], 'publisher': PUBLISHER, 'url': 'https://kunishitei.bunka.go.jp/', 'accessed': '2026-12-16'})
        hl = []
        for k, t in enumerate(x for x in r['top'] if x['name']):
            tid = '%s-%d' % (sid, k + 1)
            sources.append({'id': tid, 'label': '文化庁', 'title': '「%s」' % t['name'], 'publisher': PUBLISHER, 'url': t['url'], 'accessed': '2026-12-16'})
            hl.append({'type': 'fact', 'text': '%s「%s」（%s）' % (t['rank'], t['name'], t['kind']), 'src': [tid]})
        items.append({
            'id': sid, 'area': AREA_OF[r['pref']], 'name': r['name'], 'reading': '',
            'pref': r['pref'], 'city': r['city'], 'lat': round(lat, 6), 'lon': round(lon, 6),
            'designation': '国指定', 'kind': r.get('kind', '美術工芸品の保管施設'), 'era': '', 'era_year': None, 'designated': '',
            'facility': r.get('facility', r['name']), 'deity_ids': [],
            'summary': {'text': r['summary'], 'status': 'verified', 'src': [sid]},
            'history': [{'type': 'fact', 'when': '2026年12月', 'text': r.get('hist') or '文化庁のデータベースで、%sの保管施設になっている（2026年12月時点）。' % (('国宝%d件・重要文化財%d件' % (r['kokuho'], r['count'] - r['kokuho'])) if r['kokuho'] else '重要文化財%d件' % r['count']), 'src': [sid]}],
            'highlights': hl, 'quiz': r['quiz'],
            'address': {'text': r['addr'], 'src': [sid + '-addr'] if r.get('addr_src') else [sid]},
            'photo': {'kind': 'placeholder'},
            'checked': '2026-12-16',
        })
        if r.get('addr_src'):   # ネットで調べた寺社の住所は、確かめたページを出典にする
            sources.append({'id': sid + '-addr', 'label': '所在地', 'title': '「%s」の所在地' % r['fac'], 'publisher': re.sub(r'^https?://([^/]+).*$', r'\1', r['addr_src']), 'url': r['addr_src'], 'accessed': '2026-12-16'})

areas = [a for a in data['areas'] if a['id'] not in KUNI_AREAS]
for aid, short, aname, view, _ in AREAS:
    mine = [s for s in items if s['area'] == aid]
    if not mine:
        continue
    lat = sorted(s['lat'] for s in mine)[len(mine) // 2]
    lon = sorted(s['lon'] for s in mine)[len(mine) // 2]
    areas.append({'id': aid, 'name': aname, 'short': short, 'pref': short, 'lat': lat, 'lon': lon, 'view': view})

data['shrines'] = keep + items
data['areas'] = areas
data['sources'] = sources
data['note'] = ('千葉県印西市の指定・登録文化財と、全国（沖縄をのぞく）の重要文化財（建造物）・重要伝統的建造物群保存地区・史跡（特別史跡をふくむ）・名勝（特別名勝をふくむ）・天然記念物（特別天然記念物をふくむ）・重要文化的景観・登録記念物・登録有形文化財（建造物）・重要有形民俗文化財・重要無形民俗文化財・登録有形民俗文化財、全国の国宝（建造物）、重要無形文化財・選定保存技術・記録作成等の措置を講ずべき無形の文化財（国選択）・登録無形文化財・登録無形民俗文化財（無形は伝わる土地に置く）、国宝・重要文化財（美術工芸品）のうち外に置かれた石燈籠・梵鐘・磨崖仏など、美術工芸品を保管する博物館・美術館など（施設ごとに1つの点にまとめる）、寺社が所蔵する美術工芸品（寺社ごとに1つの点にまとめ、寺社のそばに置く）。'
                '印西市の分は印西市の公式ページ、国の分は文化庁「国指定文化財等データベース」をもとに要約したもの（各件の出典を参照）。位置は目安。')
io.open(out_path, 'w', encoding='utf-8').write(json.dumps(data, ensure_ascii=False, indent=1) + '\n')
print(len(keep), 'kept +', len(items), 'added;', 'missing texts:', len(missing), missing[:5], '; outside map:', outside)
